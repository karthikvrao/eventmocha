import json
import asyncio
import logging
from datetime import datetime, timezone as utc_timezone
from typing import List, Dict
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, Depends, HTTPException, Request
from firebase_admin import auth as fb_auth

from ..config import settings
from ..services import firestore_service
from ..services.token_service import has_workspace_consent
from .auth import get_current_user
from ..models.chat import InitChatRequest, InitChatResponse
from google.genai import types
from app.utils.helpers import parse_agent_response, process_image
from .session_utils import prepare_session_state, maybe_refresh_workspace_token
from app.utils.constants import (
    AGENT_CONTENT_GENERATION_MANAGER,
    WsMessageType,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])


@router.post("/api/chat/init", response_model=InitChatResponse)
async def init_chat(payload: InitChatRequest, request: Request, user: dict = Depends(get_current_user)):
    """Initialize a new chat session and draft event for the authenticated user."""
    user_id = user["uid"]
    session_service = request.app.state.session_service
    app_name = settings.agent_app_name

    # 1. Pre-generate the event ID to seed into the ADK session state upfront
    #    This ensures all downstream agents (even the first one) have the ID.
    event_id = firestore_service.generate_document_id()
    
    # 2. Build initial event_data in the nested Event+EventMetadata shape.
    #    This is the canonical shape used by both Firestore and agent session state.
    metadata: dict = {}
    if payload.event_type:
        metadata["event_type"] = payload.event_type

    event_data: dict = {"name": payload.name}
    if payload.description:
        event_data["description"] = payload.description
    if metadata:
        event_data["metadata"] = metadata

    # 3. Create the session in the session service
    #    Seed it with the event_id, event_info, user_id, and workspace_consent.
    #    This ensures even the first run in a fresh session has the correct context.
    initial_state = {
        "event_id": event_id,
        "event_info": event_data,   # nested shape — agents read/write this
        "user_id": user_id,
        "workspace_consent": await has_workspace_consent(user_id),
    }

    adk_session = await session_service.create_session(
        app_name=app_name,
        user_id=user_id,
        state=initial_state,
    )
    generated_session_id = adk_session.id
    logger.info(f"Created ADK session {generated_session_id} for user {user_id} with event_id {event_id}")

    # 4. Create draft event + chat session record in Firestore
    #    using the session ID and event ID we've established.
    #    event_data now shared the same shape as event_info.
    result = await firestore_service.create_event_and_session(
        user_id=user_id,
        event_data=event_data,
        session_id=generated_session_id,
        event_id=event_id,
    )

    return result


@router.get("/api/chat/{session_id}/history")
async def get_chat_history(session_id: str, request: Request, user: dict = Depends(get_current_user)):
    """Fetch the full chat history for a session to reconstruct the timeline."""
    # Access session_service from app state (set in main.py) to avoid circular imports
    session_service = request.app.state.session_service
    app_name = settings.agent_app_name
    user_id = user["uid"]
    
    session = await session_service.get_session(
        app_name=app_name, user_id=user_id, session_id=session_id
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
        
    messages: List[Dict] = []
    
    # Iterate through the ADK session timeline
    for session_event in session.events:
        try:
            # 1. Handle user speech transcription event (from voice mode, doesn't have event.content)
            input_transcription = getattr(session_event, "input_transcription", None)
            if input_transcription and getattr(input_transcription, "text", None):
                timestamp_val = getattr(session_event, "timestamp", None)
                ts_formatted = (
                    datetime.fromtimestamp(timestamp_val, tz=utc_timezone.utc).isoformat()
                    if timestamp_val
                    else None
                )
                msg_payload = {
                    "type": WsMessageType.MESSAGE,
                    "role": "user",
                    "text": input_transcription.text.strip(),
                    "timestamp": ts_formatted,
                }
                if msg_payload["text"]:
                    messages.append(msg_payload)
                continue

            # 1b. Handle agent speech transcription event (from voice mode, doesn't have event.content)
            output_transcription = getattr(session_event, "output_transcription", None)
            if output_transcription and getattr(output_transcription, "text", None):
                timestamp_val = getattr(session_event, "timestamp", None)
                ts_formatted = (
                    datetime.fromtimestamp(timestamp_val, tz=utc_timezone.utc).isoformat()
                    if timestamp_val
                    else None
                )
                msg_payload = {
                    "type": WsMessageType.MESSAGE,
                    "role": "assistant",
                    "text": output_transcription.text.strip(),
                    "timestamp": ts_formatted,
                }
                if msg_payload["text"]:
                    messages.append(msg_payload)
                continue

            # 2. Handle standard events with content (typing or final agent response)
            content = getattr(session_event, "content", None)
            if not content or not getattr(content, "parts", None):
                continue
                
            author_val = getattr(session_event, "author", "assistant")
            role_val = "user" if author_val == "user" else "assistant"
            parts_list = content.parts
            raw_text = "\n".join([part_elem.text for part_elem in parts_list if getattr(part_elem, "text", None)])
            
            # Only include final responses for assistant or any user input.
            # Skip CGM intermediate responses — ResponseFormatter's output is canonical.
            if role_val == "assistant":
                is_final = False
                if hasattr(session_event, "is_final_response"):
                    is_final = session_event.is_final_response()
                if not is_final:
                    continue
                if author_val == AGENT_CONTENT_GENERATION_MANAGER:
                    continue

            timestamp_val = getattr(session_event, "timestamp", None)
            ts_formatted = (
                datetime.fromtimestamp(timestamp_val, tz=utc_timezone.utc).isoformat()
                if timestamp_val
                else None
            )
            
            msg_payload = {
                "type": WsMessageType.MESSAGE,
                "role": role_val,
                "text": raw_text,
                "timestamp": ts_formatted,
            }
            
            # Parse structured JSON from assistant responses
            # Uses the same shared parser as the WebSocket handler so the UI renders
            # identically on page refresh.
            if role_val == "assistant":
                parsed_dict = parse_agent_response(raw_text)
                msg_payload.update(parsed_dict)
                has_media = bool(msg_payload.get("media_refs"))
                has_workspace = bool(msg_payload.get("workspace_results"))
                has_html = bool(msg_payload.get("html_content"))
                has_text = bool(msg_payload.get("text", "").strip())
                if not (has_text or has_media or has_workspace or has_html):
                    continue
            elif role_val == "user":
                if not msg_payload.get("text", "").strip():
                    continue

            messages.append(msg_payload)
        except Exception as error_message:
            logger.error(f"Error parsing session event {getattr(session_event, 'id', 'unknown')}: {error_message}", exc_info=True)
            continue
            
    return {"messages": messages}


@router.websocket("/api/chat/ws/{event_id}/{user_id}/{session_id}")
async def chat_ws(
    websocket: WebSocket,
    event_id: str,
    user_id: str,
    session_id: str,
    token: str = Query(...),
    timezone: str = Query(default=""),
):
    """WebSocket endpoint for interactive agent chat."""
    
    # Authenticate via Firebase token in query string with dev fallback
    try:
        claims = fb_auth.verify_id_token(token)
        if claims.get("uid") != user_id:
            await websocket.close(code=1008, reason="User ID does not match token")
            return
    except Exception as auth_error:
        if settings.runtime_env == "local" and token in ("dev-token", "test-token", "dummy"):
            logger.info(f"Using local dev token for user {user_id}")
        else:
            logger.warning(f"WebSocket auth failed: {auth_error}")
            await websocket.close(code=1008, reason=f"Invalid token: {auth_error}")
            return

    app_name = settings.agent_app_name
    runner = websocket.app.state.runner
    session_service = websocket.app.state.session_service

    # Get the ADK session — it should already exist from init_chat.
    # If not found, create a new one (letting the service generate the ID).
    existing_session = await session_service.get_session(
        app_name=app_name, user_id=user_id, session_id=session_id
    )
    if not existing_session:
        logger.warning(f"Session {session_id} not found in session service for user {user_id}. Creating a new one.")
        new_session = await session_service.create_session(
            app_name=app_name, 
            user_id=user_id,
            state={"event_id": event_id}
        )
        # Update the session_id to match what the service generated
        session_id = new_session.id
        logger.info(f"Created new ADK session {session_id} for user {user_id}")
        existing_session = new_session

        # Persist updated session_id in Firestore
        try:
            updated_session = await firestore_service.update_session_id_for_event(event_id, session_id)
            if updated_session:
                logger.info(f"Updated Firestore session record for event {event_id} with new session_id {session_id}")
            else:
                logger.warning(f"No Firestore session record found to update for event {event_id}")
        except Exception as update_err:
            logger.error(f"Failed to update Firestore session record for event {event_id}: {update_err}")

    # Ensure event_id is present in session state
    if "event_id" not in existing_session.state:
        existing_session.state["event_id"] = event_id

    # Seed initial event data from Firestore if not already in state
    # The Firestore doc is already in the nested Event+EventMetadata shape,
    # so we can use it directly as event_info without any remapping.
    if "event_info" not in existing_session.state or not existing_session.state["event_info"]:
        try:
            event_record = await firestore_service.get_event_by_id(event_id)
            if event_record:
                skip_keys = {"id", "created_at", "updated_at", "created_by", "updated_by", "status"}
                event_info_dict = {key: val for key, val in event_record.items() if key not in skip_keys and val}
                existing_session.state["event_info"] = event_info_dict
                logger.info(f"Seeded event_info from Firestore for session {session_id}")
        except Exception as seed_err:
            logger.error(f"Failed to seed event_info for session {session_id}: {seed_err}")

    # Seed workspace state into the remote Vertex AI session before run_async.
    # We call the shared prepare_session_state helper.
    pending_state_delta = await prepare_session_state(
        user_id=user_id,
        timezone=timezone,
        existing_session=existing_session
    )

    # Hydrate generated media assets from Firestore into ADK session state
    try:
        await firestore_service.hydrate_generated_assets(existing_session.state, event_id)
        logger.info(f"Hydrated generated assets for session {session_id}, event {event_id}")
    except Exception as hyd_err:
        logger.warning(f"Failed to hydrate generated assets: {hyd_err}")

    await websocket.accept()
    message_queue = asyncio.Queue()

    async def upstream_task() -> None:
        """Receives messages from WebSocket and places them in the processing queue."""
        while True:
            raw_data = await websocket.receive_text()
            try:
                request_data = json.loads(raw_data)
                user_msg = {
                    "text": request_data.get("text", ""),
                    "image_urls": request_data.get("image_urls", []),
                    "selected_asset_ids": request_data.get("selected_asset_ids", []),
                }
            except json.JSONDecodeError:
                user_msg = {"text": raw_data, "image_urls": [], "selected_asset_ids": []}
            
            if user_msg["text"].strip() or user_msg["image_urls"] or user_msg["selected_asset_ids"]:
                logger.info(
                    f"Queueing user message for session {session_id}: {user_msg['text'][:50]}... "
                    f"({len(user_msg['image_urls'])} image(s), {len(user_msg['selected_asset_ids'])} selected asset(s))"
                )
                await message_queue.put(user_msg)
            else:
                logger.info(f"Ignoring empty message for session {session_id}")

    async def downstream_task() -> None:
        """Pulls messages from queue and runs the ADK agent, streaming responses back."""
        while True:
            user_msg = await message_queue.get()
            
            content_parts = []
            if user_msg["text"].strip():
                content_parts.append(types.Part.from_text(text=user_msg["text"]))
            
            # Process all uploaded images into multimodal Parts for the agent
            for image_url in user_msg.get("image_urls", []):
                try:
                    image_part = await asyncio.to_thread(process_image, image_url)
                    content_parts.append(image_part)
                    logger.info(f"Processed user image: {image_url}")
                except Exception as image_err:
                    logger.error(f"Failed to process user image {image_url}: {image_err}")
            
            # ── Smart token refresh ──────────────────────────────────────
            # Check if the workspace token is about to expire (within 10 min)
            # and proactively re-mint. This avoids minting on every message
            # while still preventing 401s on long-lived WebSocket sessions.
            try:
                refresh_delta = await maybe_refresh_workspace_token(existing_session, user_id)
                if refresh_delta:
                    pending_state_delta.update(refresh_delta)
            except Exception as refresh_err:
                logger.warning(f"Failed to check workspace token refresh: {refresh_err}")

            # Combine any pending state delta with the refresh delta
            run_state_delta = {}
            if pending_state_delta:
                run_state_delta.update(pending_state_delta)

            # Handle targeted media revision if asset IDs are selected
            selected_ids = user_msg.get("selected_asset_ids", [])
            if selected_ids:
                run_state_delta["selected_asset_ids"] = selected_ids
                run_state_delta["user_critique"] = user_msg.get("text", "")
                
                # Resolve target asset details for all selected IDs from flat generated_assets registry
                assets_registry = existing_session.state.get("generated_assets", {})
                if not isinstance(assets_registry, dict):
                    assets_registry = {}

                resolved_targets = []
                for aid in selected_ids:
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

                        # Check historical snapshot (e.g. user selected v2 in history)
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

                if resolved_targets:
                    run_state_delta["revision_targets"] = resolved_targets
                    logger.info(
                        f"Targeting {len(resolved_targets)} media asset(s) for revision: "
                        f"{[t.get('content_category') for t in resolved_targets]}"
                    )
            
            # Pass the user's message to the ADK runner.
            # The workspace access token, user_id, and consent will be applied
            # via state_delta parameter of run_async.
            event_info_preview = existing_session.state.get("event_info", {})
            consent_preview = existing_session.state.get("workspace_consent")
            has_token = bool(existing_session.state.get("_workspace_access_token") or run_state_delta.get("_workspace_access_token"))
            logger.info(
                f"=== [WS RUN AGENT START] user={user_id}, session={session_id}, event_id={event_id} ===\n"
                f" -> event_info keys: {list(event_info_preview.keys()) if isinstance(event_info_preview, dict) else event_info_preview}\n"
                f" -> workspace_consent: {consent_preview!r} | has_access_token: {has_token}\n"
                f" -> user_msg text: {user_msg.get('text', '')[:100]!r}\n"
                f" -> selected_asset_ids: {selected_ids}"
            )

            # Capture state before run to detect changes (e.g. via EventInfoGatherer)
            state_before = json.dumps(existing_session.state.get("event_info", {}), sort_keys=True)

            # Signal thinking status to client
            await websocket.send_json({"type": "thinking"})
            
            event_count = 0
            try:
                async for event_item in runner.run_async(
                    user_id=user_id,
                    session_id=session_id,
                    new_message=types.Content(
                        role="user", 
                        parts=content_parts
                    ),
                    state_delta=run_state_delta if run_state_delta else None
                ):
                    # Once run_async begins yielding (meaning context setup completed),
                    # the state_delta has been successfully persisted. We can clear the pending delta.
                    pending_state_delta.clear()
                    event_count += 1
                    logger.info(f"Agent event {event_count} received: author={event_item.author}, type={type(event_item)}")
                    
                    # Log tool calls and responses for observability
                    if event_item.content and event_item.content.parts:
                        for part_elem in event_item.content.parts:
                            if hasattr(part_elem, "function_call") and part_elem.function_call:
                                fn_call = part_elem.function_call
                                logger.info(f" -> ToolCall: {fn_call.name}({fn_call.args})")
                            if hasattr(part_elem, "function_response") and part_elem.function_response:
                                fn_res = part_elem.function_response
                                res_str = str(getattr(fn_res, "response", ""))
                                res_summary = res_str #[:200] + "..." if len(res_str) > 200 else res_str
                                logger.info(f" <- ToolResult: {fn_res.name} = {res_summary}")
                                # Log the FULL plan from ResearchAndPlanner for debugging
                                # (the default 200-char truncation hides the image prompts)
                                if fn_res.name == "ResearchAndPlanner":
                                    logger.info(f" <- [FULL PLAN] ResearchAndPlanner:\n{res_str}")

                    # Send partial text chunks (streaming) to client for non-final events.
                    if event_item.content and event_item.content.parts and not event_item.is_final_response():
                        text_chunk = "".join(
                            part_elem.text for part_elem in event_item.content.parts
                            if hasattr(part_elem, "text") and part_elem.text
                        )
                        if text_chunk and event_item.author not in (AGENT_CONTENT_GENERATION_MANAGER,):
                            await websocket.send_json({
                                "type": WsMessageType.STREAM,
                                "text": text_chunk,
                                "author": event_item.author
                            })

                    # When the agent responds, send it back to the client.
                    # Skip ContentGenerationManager's final response — it's intermediate.
                    # ResponseFormatter (next in the ContentPipeline SequentialAgent)
                    # produces the canonical final output that should be sent to the client.
                    if event_item.is_final_response():
                        # Safeguard: skip empty control events
                        if not event_item.content or not event_item.content.parts:
                            logger.debug(f"Skipping empty final response event from {event_item.author}")
                            continue

                        text_parts_list = []
                        for part_elem in event_item.content.parts:
                            if hasattr(part_elem, "text") and part_elem.text:
                                text_parts_list.append(part_elem.text)
                        raw_response_text = "\n".join(text_parts_list)

                        # Diagnostic: log full raw response from any responding agent
                        logger.info(
                            f"[chat.py] Final response from author='{event_item.author}' "
                            # f"(length {len(raw_response_text)} chars):\n{raw_response_text[:100]}"
                            f"(length {len(raw_response_text)} chars):\n{raw_response_text}"
                        )

                        # CGM is an intermediate step in ContentPipeline; ResponseFormatter
                        # reads session state and produces the canonical structured JSON.
                        if event_item.author == AGENT_CONTENT_GENERATION_MANAGER:
                            logger.info(
                                "[chat.py] Logged intermediate CGM response. Skipping WebSocket dispatch "
                                "so ResponseFormatter can provide the canonical formatted payload."
                            )
                            continue

                        # Use the shared parser to extract media, HTML, workspace results
                        parsed_response = parse_agent_response(raw_response_text)
                        response_payload = {
                            "type": WsMessageType.MESSAGE,
                            "author": event_item.author,
                            **parsed_response,
                        }

                        logger.info(
                            f"[chat.py] Dispatched to client for author='{event_item.author}' | "
                            f"keys={list(parsed_response.keys())} | "
                            f"media_refs={len(parsed_response.get('media_refs', []))} | "
                            f"workspace_results={len(parsed_response.get('workspace_results', []))}"
                        )

                        await websocket.send_json(response_payload)
                        logger.info(f"Sent final response to client for session {session_id}")

                # Clean up temporary revision state variables after run completion
                existing_session.state.pop("user_critique", None)
                existing_session.state.pop("revision_targets", None)
                existing_session.state.pop("selected_asset_ids", None)

                # After the run finishes, check if the event_info state changed
                state_after = json.dumps(existing_session.state.get("event_info", {}), sort_keys=True)
                if state_before != state_after:
                    logger.info(f"State change detected for session {session_id}, notifying frontend.")
                    await websocket.send_json({
                        "type": WsMessageType.STATE_UPDATE,
                        "event_info": existing_session.state["event_info"]
                    })
            except Exception as loop_err:
                import traceback
                error_msg = f"Oops! I encountered an error while processing that request: {str(loop_err)}\n\nPlease try repeating your request."
                logger.error(f"Runner loop error for user={user_id}, session={session_id}: {repr(loop_err)}\n{traceback.format_exc()}")
                await websocket.send_json({
                    "type": WsMessageType.ERROR,
                    "author": "System",
                    "text": error_msg
                })
            finally:
                message_queue.task_done()

    try:
        logger.debug("Starting asyncio.gather for upstream and downstream tasks")
        await asyncio.gather(upstream_task(), downstream_task(), return_exceptions=True)
        logger.debug("asyncio.gather completed normally")
    except WebSocketDisconnect:
        logger.debug("Client disconnected normally")
    except asyncio.CancelledError:
        logger.debug("asyncio.gather was cancelled")
    except Exception as ws_err:
        logger.error(f"WebSocket error: {ws_err}")
        await websocket.close(code=1011, reason="Internal error")
