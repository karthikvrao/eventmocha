"""WebSocket endpoint for live voice chat using ADK's run_live (bidirectional streaming).

Architecture: Two concurrent tasks run inside a single WebSocket connection:
  - upstream_task   (client -> agent): Reads binary PCM audio frames and JSON
                    control messages from the browser, pushes them into a
                    LiveRequestQueue consumed by the ADK runner.
  - downstream_task (agent -> client): Iterates over the AsyncGenerator from
                    runner.run_live(), forwarding audio chunks (as binary WS
                    frames), transcripts, final response cards, interruptions,
                    and state-change notifications to the browser.

Both tasks are launched with asyncio.gather; if either raises an exception the
other is cancelled via gather's default propagation.

Audio pipeline:
  - Input:  16-bit PCM @ 16kHz mono (from browser AudioWorklet)
  - Output: 24-bit PCM @ 24kHz mono (from Gemini Live API, relayed as-is)
"""

import json
import asyncio
import uuid
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from firebase_admin import auth as fb_auth
from google.adk.agents.live_request_queue import LiveRequestQueue
from google.adk.agents.run_config import RunConfig, StreamingMode
from google.adk.events import Event, EventActions
from google.genai import types

from ..config import settings
from ..services import firestore_service
from .session_utils import prepare_session_state, maybe_refresh_workspace_token
from app.utils.helpers import process_image, parse_agent_response
from app.utils.constants import (
    AUDIO_PCM_MIME_TYPE,
    AGENT_CONTENT_GENERATION_MANAGER,
    WsMessageType,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["voice-chat"])


@router.websocket("/api/chat/voice-ws/{event_id}/{user_id}/{session_id}")
async def voice_chat_websocket(
    websocket: WebSocket,
    event_id: str,
    user_id: str,
    session_id: str,
    token: str = Query(...),
    timezone: str = Query(default=""),
) -> None:
    """WebSocket endpoint for bidirectional voice streaming with the ADK agent.

    Auth: Firebase ID token passed as a query parameter (required by the
    browser WebSocket API which doesn't support custom headers).

    Phases:
      1. Authentication & session bootstrap (sync, before accept).
      2. Accept the WebSocket and set up the LiveRequestQueue.
      3. Run upstream + downstream + token-refresh tasks via asyncio.gather.
      4. Cleanup on disconnect or error.
    """
    # ── Phase 1: Authentication ───────────────────────────────────────────────
    try:
        claims = fb_auth.verify_id_token(token)
        if claims["uid"] != user_id:
            await websocket.close(code=1008, reason="User ID does not match token")
            return
    except Exception as auth_err:
        await websocket.close(code=1008, reason=f"Invalid token: {auth_err}")
        return

    app_name = settings.agent_app_name
    runner = websocket.app.state.voice_runner
    session_service = websocket.app.state.session_service

    # ── Phase 2: Session Bootstrap ────────────────────────────────────────────
    existing_session = await session_service.get_session(
        app_name=app_name, user_id=user_id, session_id=session_id
    )
    if not existing_session:
        logger.warning(f"Session {session_id} not found. Creating a new one.")
        new_session = await session_service.create_session(
            app_name=app_name, 
            user_id=user_id,
            state={"event_id": event_id}
        )
        session_id = new_session.id
        existing_session = new_session
        try:
            await firestore_service.update_session_id_for_event(event_id, session_id)
        except Exception as update_err:
            logger.error(f"Failed to update Firestore session record: {update_err}")

    if "event_id" not in existing_session.state:
        existing_session.state["event_id"] = event_id

    # Seed initial event data from Firestore if not in state
    if "event_info" not in existing_session.state or not existing_session.state["event_info"]:
        try:
            event_record = await firestore_service.get_event_by_id(event_id)
            if event_record:
                skipped_fields = {"id", "created_at", "updated_at", "created_by", "updated_by", "status"}
                event_info_data = {
                    key: val for key, val in event_record.items()
                    if key not in skipped_fields and val
                }
                existing_session.state["event_info"] = event_info_data
                logger.info(f"Seeded event_info from Firestore for voice session {session_id}")
        except Exception as seed_err:
            logger.error(f"Failed to seed event_info for voice session {session_id}: {seed_err}")

    # Hydrate generated media assets from Firestore into ADK session state
    try:
        await firestore_service.hydrate_generated_assets(existing_session.state, event_id)
        logger.info(f"Hydrated generated assets for voice session {session_id}, event {event_id}")
    except Exception as hyd_err:
        logger.warning(f"Failed to hydrate generated assets for voice session: {hyd_err}")

    # Prepare initial session state (consent, local time, timezone, initial token)
    pending_state_delta = await prepare_session_state(
        user_id=user_id,
        timezone=timezone,
        existing_session=existing_session
    )
    if pending_state_delta:
        state_event = Event(
            invocation_id=str(uuid.uuid4()),
            author="VoiceOrchestrator",
            actions=EventActions(state_delta=pending_state_delta),
        )
        await session_service.append_event(session=existing_session, event=state_event)
        logger.info(f"Appended initial session state delta to session {session_id}")

    # ── Phase 3: Accept & Start Streaming ─────────────────────────────────────
    await websocket.accept()
    logger.info(f"Voice WS accepted: session_id={session_id}")

    live_request_queue = LiveRequestQueue()

    # ── Upstream: client -> agent ──────────────────────────────────────────────
    async def upstream_task() -> None:
        """Reads frames from the browser WebSocket and pushes them into LiveRequestQueue."""
        logger.info("upstream_task started for voice session")
        chunk_count = 0
        byte_count = 0
        while True:
            raw_message = await websocket.receive()

            # Handle client disconnect message
            if raw_message.get("type") == "websocket.disconnect":
                disconnect_code = raw_message.get("code", 1000)
                logger.info(f"Upstream received websocket.disconnect with code {disconnect_code}")
                raise WebSocketDisconnect(code=disconnect_code)

            # Binary frame -> PCM16 audio chunk (16kHz mono)
            if "bytes" in raw_message and raw_message["bytes"]:
                audio_bytes: bytes = raw_message["bytes"]
                chunk_count += 1
                byte_count += len(audio_bytes)
                if chunk_count % 100 == 0:
                    import struct
                    peak_level = 0
                    if len(audio_bytes) >= 2:
                        try:
                            # PCM16 is 2 bytes per sample, little-endian signed short '<h'
                            samples = struct.unpack(f"<{len(audio_bytes)//2}h", audio_bytes)
                            peak_level = max(abs(sample_val) for sample_val in samples)
                        except Exception as unpack_err:
                            logger.error(f"Error unpacking audio samples: {unpack_err}")
                    logger.info(
                        f"[VoiceWS Upstream] Received {chunk_count} audio chunks ({byte_count} bytes). "
                        f"Peak amplitude of last chunk: {peak_level}"
                    )
                live_request_queue.send_realtime(
                    types.Blob(data=audio_bytes, mime_type=AUDIO_PCM_MIME_TYPE)
                )

            # Text frame -> JSON control/inline message
            elif "text" in raw_message and raw_message["text"]:
                payload = json.loads(raw_message["text"])
                msg_type = payload.get("type")

                if msg_type in ("text", "context_update"):
                    text_input = payload.get("text", "")
                    image_urls = payload.get("image_urls", [])
                    selected_asset_ids = payload.get("selected_asset_ids", [])

                    # If asset IDs are staged with the text/voice message, inject revision target context
                    if selected_asset_ids:
                        assets_registry = existing_session.state.get("generated_assets", {})
                        if not isinstance(assets_registry, dict):
                            assets_registry = {}

                        resolved_targets = []
                        for aid in selected_asset_ids:
                            # 1. Exact match on root_asset_id
                            if aid in assets_registry:
                                entry = assets_registry[aid]
                                resolved_targets.append({
                                    "asset_id": entry.get("active_asset_id") or entry.get("root_asset_id"),
                                    "root_asset_id": entry.get("root_asset_id"),
                                    "active_asset_id": entry.get("active_asset_id"),
                                    "version": entry.get("version", 1),
                                    "public_url": entry.get("active_url"),
                                    "thumbnail_url": entry.get("active_thumbnail_url"),
                                    "gcs_path": entry.get("gcs_path"),
                                    "description_as_json": entry.get("description_as_json"),
                                    "revision_notes": entry.get("revision_notes"),
                                    "content_category": entry.get("content_category"),
                                    "asset_type": entry.get("asset_type"),
                                    "title": entry.get("title"),
                                })
                                continue

                            # 2. Check active_asset_id or specific history snapshot across all entries
                            for entry in assets_registry.values():
                                if not isinstance(entry, dict):
                                    continue

                                # Check historical snapshot
                                history_item = next(
                                    (h for h in entry.get("history", []) if str(h.get("asset_id")) == str(aid)),
                                    None
                                )
                                if history_item:
                                    resolved_targets.append({
                                        "asset_id": history_item.get("asset_id"),
                                        "root_asset_id": entry.get("root_asset_id"),
                                        "parent_asset_id": history_item.get("parent_asset_id"),
                                        "version": history_item.get("version", 1),
                                        "public_url": history_item.get("public_url"),
                                        "thumbnail_url": history_item.get("thumbnail_url"),
                                        "gcs_path": history_item.get("gcs_path"),
                                        "description_as_json": history_item.get("description_as_json"),
                                        "revision_notes": history_item.get("revision_notes"),
                                        "content_category": history_item.get("content_category") or entry.get("content_category"),
                                        "asset_type": entry.get("asset_type"),
                                        "title": history_item.get("title") or entry.get("title"),
                                    })
                                    break

                                # Check active_asset_id
                                if str(entry.get("active_asset_id")) == str(aid):
                                    resolved_targets.append({
                                        "asset_id": entry.get("active_asset_id"),
                                        "root_asset_id": entry.get("root_asset_id"),
                                        "active_asset_id": entry.get("active_asset_id"),
                                        "version": entry.get("version", 1),
                                        "public_url": entry.get("active_url"),
                                        "thumbnail_url": entry.get("active_thumbnail_url"),
                                        "gcs_path": entry.get("gcs_path"),
                                        "description_as_json": entry.get("description_as_json"),
                                        "revision_notes": entry.get("revision_notes"),
                                        "content_category": entry.get("content_category"),
                                        "asset_type": entry.get("asset_type"),
                                        "title": entry.get("title"),
                                    })
                                    break

                        existing_session.state["selected_asset_ids"] = selected_asset_ids
                        if resolved_targets:
                            existing_session.state["revision_targets"] = resolved_targets
                            logger.info(
                                f"[VoiceWS] Staged {len(resolved_targets)} asset(s) for revision: "
                                f"{[t.get('content_category') for t in resolved_targets]}"
                            )
                    if text_input:
                        existing_session.state["user_critique"] = text_input

                    content_parts = []
                    if text_input:
                        content_parts.append(types.Part.from_text(text=text_input))

                    for img_url in image_urls:
                        try:
                            img_part = await asyncio.to_thread(process_image, img_url)
                            content_parts.append(img_part)
                            logger.info(f"Processed voice mode file upload: {img_url}")
                        except Exception as img_err:
                            logger.error(f"Failed to process image {img_url} in voice mode: {img_err}")

                    if content_parts:
                        live_request_queue.send_content(
                            types.Content(role="user", parts=content_parts)
                        )

                elif msg_type == "end_of_turn":
                    # Signals user finished speaking (triggers manual turn end)
                    live_request_queue.send_realtime(
                        types.Blob(data=b"", mime_type=AUDIO_PCM_MIME_TYPE)
                    )

    # ── Downstream: agent -> client ────────────────────────────────────────────
    async def downstream_task() -> None:
        """Reads events from runner.run_live and forwards them to the browser."""
        logger.debug("downstream_task started, calling runner.run_live()")

        state_before = json.dumps(
            existing_session.state.get("event_info", {}), sort_keys=True
        )

        run_config = RunConfig(
            streaming_mode=StreamingMode.BIDI,
            response_modalities=["AUDIO"],
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            speech_config=types.SpeechConfig(
                language_code="en-US",
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=settings.voice_name
                    )
                )
            ),
            session_resumption=types.SessionResumptionConfig(),
            context_window_compression=types.ContextWindowCompressionConfig(
                trigger_tokens=102400,
                sliding_window=types.SlidingWindow(target_tokens=89600)
            ),
        )

        event_count = 0
        
        def update_transcript_buffer(previous_text: str, incoming_chunk: str) -> str:
            clean_prev = previous_text.strip()
            clean_inc = incoming_chunk.strip()
            if not clean_prev:
                return clean_inc
            if not clean_inc:
                return clean_prev
            if clean_inc.lower().startswith(clean_prev.lower()):
                return clean_inc
            if clean_prev.lower().endswith(clean_inc.lower()):
                return clean_prev
            return f"{clean_prev} {clean_inc}"

        # Turn-level accumulators to group fragmented agent speech chunks into a single message
        accumulated_text_parts = []
        accumulated_agent_transcript = ""
        accumulated_media_refs = []
        accumulated_workspace_results = []
        accumulated_html_content = ""
        last_author = None

        async for event_item in runner.run_live(
            user_id=user_id,
            session_id=session_id,
            live_request_queue=live_request_queue,
            run_config=run_config,
        ):
            event_count += 1
            has_content = event_item.content is not None
            part_count = len(event_item.content.parts) if (event_item.content and event_item.content.parts) else 0
            logger.info(
                f"[VoiceWS Downstream] Event #{event_count} yielded: "
                f"author={event_item.author}, "
                f"interrupted={event_item.interrupted}, "
                f"has_content={has_content} ({part_count} parts), "
                f"input_transcription={event_item.input_transcription is not None}, "
                f"output_transcription={event_item.output_transcription is not None}, "
                f"is_final={event_item.is_final_response()}, "
                f"turn_complete={getattr(event_item, 'turn_complete', None)}"
            )

            # ── Interrupted ───────────────────────────────────────────────
            if event_item.interrupted:
                logger.info(f"Agent interrupted in voice session {session_id}")
                accumulated_text_parts.clear()
                accumulated_agent_transcript = ""
                accumulated_media_refs.clear()
                accumulated_workspace_results.clear()
                accumulated_html_content = ""
                last_author = None
                
                await websocket.send_json({"type": WsMessageType.INTERRUPTED})
                continue

            # ── User Speech Transcript ────────────────────────────────────
            if event_item.input_transcription:
                # User starts speaking, reset agent accumulators for next turn
                accumulated_text_parts.clear()
                accumulated_agent_transcript = ""
                accumulated_media_refs.clear()
                accumulated_workspace_results.clear()
                accumulated_html_content = ""
                last_author = None

                transcript_text = event_item.input_transcription.text
                if transcript_text:
                    await websocket.send_json({
                        "type": WsMessageType.TRANSCRIPT,
                        "role": "user",
                        "text": transcript_text,
                    })

            # ── Agent Speech Transcript ───────────────────────────────────
            elif event_item.output_transcription:
                transcript_text = event_item.output_transcription.text
                if transcript_text:
                    accumulated_agent_transcript = update_transcript_buffer(
                        accumulated_agent_transcript, transcript_text
                    )
                    await websocket.send_json({
                        "type": WsMessageType.TRANSCRIPT,
                        "role": "agent",
                        "text": transcript_text,
                    })

            # ── Audio Output Chunk ────────────────────────────────────────
            if event_item.content and event_item.content.parts:
                for part_elem in event_item.content.parts:
                    if part_elem.inline_data and part_elem.inline_data.data:
                        mime_type = part_elem.inline_data.mime_type.lower()
                        if mime_type.startswith("audio/"):
                            await websocket.send_bytes(part_elem.inline_data.data)

            # ── Content Accumulation (Agent Visual & Structured Content) ──
            if event_item.content and event_item.content.parts and event_item.author != "user":
                if event_item.author == AGENT_CONTENT_GENERATION_MANAGER:
                    logger.info("Skipping intermediate CGM response in voice mode")
                else:
                    last_author = event_item.author
                    text_parts = [
                        part_elem.text for part_elem in event_item.content.parts
                        if hasattr(part_elem, "text") and part_elem.text
                    ]
                    raw_response_text = "\n".join(text_parts).strip()
                    
                    if raw_response_text:
                        # Extract structured media, HTML, and workspace actions
                        parsed_payload = parse_agent_response(raw_response_text)
                        
                        if parsed_payload.get("media_refs"):
                            accumulated_media_refs.extend(parsed_payload["media_refs"])
                        if parsed_payload.get("workspace_results"):
                            accumulated_workspace_results.extend(parsed_payload["workspace_results"])
                        if parsed_payload.get("html_content"):
                            if accumulated_html_content:
                                accumulated_html_content += "\n" + parsed_payload["html_content"]
                            else:
                                accumulated_html_content = parsed_payload["html_content"]
                        
                        # Fallback text only for non-audio final responses
                        if event_item.is_final_response() and parsed_payload.get("text"):
                            accumulated_text_parts.append(parsed_payload["text"])

            # ── GoAway Event ──────────────────────────────────────────────
            if getattr(event_item, "go_away", False):
                logger.info(f"Model sent GoAway event for voice session {session_id}")
                await websocket.send_json({
                    "type": WsMessageType.ERROR,
                    "text": "The voice session has expired. Reconnecting...",
                    "go_away": True,
                })
                break

            # ── Turn Complete (consolidated response message) ────────────
            if getattr(event_item, "turn_complete", False):
                logger.info(f"Turn complete detected for voice session {session_id}")
                # Spoken audio transcription is the authoritative dialogue text for voice turns
                final_consolidated_text = accumulated_agent_transcript.strip()
                if not final_consolidated_text and accumulated_text_parts:
                    final_consolidated_text = "\n".join(accumulated_text_parts).strip()
                
                if (final_consolidated_text or accumulated_media_refs or 
                    accumulated_workspace_results or accumulated_html_content):
                    response_payload = {
                        "type": WsMessageType.MESSAGE,
                        "author": last_author or event_item.author,
                        "text": final_consolidated_text,
                        "media_refs": accumulated_media_refs,
                        "workspace_results": accumulated_workspace_results,
                        "html_content": accumulated_html_content if accumulated_html_content else None
                    }
                    await websocket.send_json(response_payload)
                    logger.info(f"Sent consolidated response message for voice session {session_id}")
                
                # Reset accumulators and turn-level revision variables for next turn
                accumulated_text_parts.clear()
                accumulated_agent_transcript = ""
                accumulated_media_refs.clear()
                accumulated_workspace_results.clear()
                accumulated_html_content = ""
                last_author = None
                existing_session.state.pop("user_critique", None)
                existing_session.state.pop("revision_targets", None)
                existing_session.state.pop("selected_asset_ids", None)

            # ── State Change Detection ────────────────────────────────────
            state_after = json.dumps(
                existing_session.state.get("event_info", {}), sort_keys=True
            )
            if state_before != state_after:
                logger.info(f"State change detected in voice session {session_id}, notifying frontend.")
                await websocket.send_json({
                    "type": WsMessageType.STATE_UPDATE,
                    "event_info": existing_session.state["event_info"],
                })
                state_before = state_after

        # End of run_live generator - send any remaining unsent accumulated content
        final_residual_text = "\n".join(accumulated_text_parts).strip()
        if not final_residual_text and accumulated_agent_transcript:
            final_residual_text = accumulated_agent_transcript.strip()
            
        if (final_residual_text or accumulated_media_refs or 
            accumulated_workspace_results or accumulated_html_content):
            residual_payload = {
                "type": WsMessageType.MESSAGE,
                "author": last_author or "assistant",
                "text": final_residual_text,
                "media_refs": accumulated_media_refs,
                "workspace_results": accumulated_workspace_results,
                "html_content": accumulated_html_content if accumulated_html_content else None
            }
            try:
                await websocket.send_json(residual_payload)
                logger.info(f"Sent residual response payload on voice WebSocket closure.")
            except Exception:
                pass

        logger.debug("run_live() generator completed for voice session")

    # ── Token Refresh Loop ────────────────────────────────────────────────────
    async def token_refresh_task() -> None:
        """Periodically refreshes the workspace token in the background."""
        try:
            while True:
                await asyncio.sleep(60)
                refresh_delta = await maybe_refresh_workspace_token(existing_session, user_id)
                if refresh_delta:
                    state_event = Event(
                        invocation_id=str(uuid.uuid4()),
                        author="user",
                        actions=EventActions(state_delta=refresh_delta),
                    )
                    await session_service.append_event(session=existing_session, event=state_event)
                    logger.info(f"Refreshed and persisted workspace token for voice session {session_id}")
        except asyncio.CancelledError:
            pass
        except Exception as refresh_loop_err:
            logger.error(f"Error in token refresh loop for voice session {session_id}: {refresh_loop_err}")

    # ── Phase 4: Run & Cleanup ────────────────────────────────────────────────
    # Run all tasks concurrently. We explicitly create and track task objects
    # to guarantee clean cancellation of all loops on disconnect or error.
    task_upstream = asyncio.create_task(upstream_task(), name=f"upstream_{session_id}")
    task_downstream = asyncio.create_task(downstream_task(), name=f"downstream_{session_id}")
    task_token_refresh = asyncio.create_task(token_refresh_task(), name=f"token_refresh_{session_id}")
    try:
        logger.debug("Starting asyncio.gather for voice streaming tasks")
        await asyncio.gather(task_upstream, task_downstream, task_token_refresh)
        logger.debug("asyncio.gather completed normally for voice session")
    except WebSocketDisconnect:
        logger.info(f"Voice client disconnected normally: session_id={session_id}")
    except Exception as stream_err:
        logger.error(f"Unexpected error in voice streaming tasks for session {session_id}: {stream_err}", exc_info=True)
        try:
            await websocket.send_json({
                "type": WsMessageType.ERROR,
                "text": "Voice session error. Please reconnect.",
            })
        except Exception:
            pass
    finally:
        # Cancel all tasks to ensure they are cleaned up and do not run in the background
        logger.debug("Cancelling background voice streaming tasks")
        task_upstream.cancel()
        task_downstream.cancel()
        task_token_refresh.cancel()

        # Wait for all tasks to acknowledge cancellation
        await asyncio.gather(task_upstream, task_downstream, task_token_refresh, return_exceptions=True)

        # Always close the queue to signal run_live() to stop, even if exceptions occurred.
        logger.debug("Closing live_request_queue for voice session")
        live_request_queue.close()
        logger.info(f"Voice WS connection closed: session_id={session_id}")
