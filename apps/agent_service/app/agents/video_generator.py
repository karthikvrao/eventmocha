"""VideoGenerator – short event video generation via Vertex AI Veo with rich HTML copy."""

import json
import logging
import re
from typing import Optional, List
from google.adk.agents import LlmAgent
from google.adk.agents.callback_context import CallbackContext
from google.adk.models import LlmResponse, LlmRequest, Gemini
from google.genai import Client, types as genai_types
from ..config import settings, get_thinking_config
from ..tools.video_tool import generate_single_video_clip
from app.services.firestore_service import (
    save_media_asset,
    hydrate_generated_assets,
)
from app.utils.constants import (
    VIDEO_PLACEHOLDER_PATTERN,
    REUSE_VIDEO_PATTERN,
    VIDEO_ASPECT_RATIO,
    VIDEO_DURATION_SECONDS,
)
from app.utils.helpers import (
    extract_planned_media_blueprints,
    extract_articles,
    build_markdown_summary,
    inject_baseline_html_for_revisions,
)

logger = logging.getLogger(__name__)


async def process_generated_video_callback(
    callback_context: CallbackContext, llm_response: LlmResponse
) -> Optional[LlmResponse]:
    """Callback triggered after VideoGenerator produces HTML with video placeholders.

    1. Checks session state for 'generated_assets', 'research_and_plan', and 'revision_targets'.
    2. Resolves [REUSE_VIDEO: <token>] by reusing existing video URLs (skipping Veo).
    3. Resolves [VIDEO: <prompt>] by calling generate_single_video_clip via Veo.
    4. Saves video asset records to Firestore and hydrates session state registry.
    5. Returns a structured JSON ContentToolResult response.
    """
    if not llm_response.content or not llm_response.content.parts:
        return None

    # Separate text parts
    text_chunks: list[str] = []
    for content_part in llm_response.content.parts:
        if getattr(content_part, "text", None):
            text_chunks.append(content_part.text)

    if not text_chunks:
        return None

    raw_html = "\n\n".join(text_chunks).strip()
    session_state = callback_context.state or {}
    event_id = session_state.get("event_id", "unknown_event")
    session_id = session_state.get("session_id", "unknown_session")
    research_and_plan = session_state.get("research_and_plan", "")
    revision_targets = session_state.get("revision_targets") or []
    user_critique = session_state.get("user_critique")
    registry = session_state.get("generated_assets", {})
    if not isinstance(registry, dict):
        registry = {}

    # Extract structured blueprints from RAP's output
    planned_blueprints = extract_planned_media_blueprints(research_and_plan)
    video_blueprint = (
        planned_blueprints.get("by_title", {}).get("event_teaser_video")
        or planned_blueprints.get("by_title", {}).get("teaser_video")
        or planned_blueprints.get("by_category", {}).get("video", {})
    )
    desc_json = video_blueprint.get("description_as_json") or {}
    rev_notes = video_blueprint.get("revision_notes")
    dynamic_aspect_ratio = desc_json.get("aspect_ratio") or video_blueprint.get("aspect_ratio") or VIDEO_ASPECT_RATIO

    # Find target predecessor asset for lineage
    video_target = next(
        (item for item in revision_targets if item.get("content_category") == "video" or item.get("asset_type") == "video"),
        None
    )
    if not video_target and (user_critique or rev_notes):
        for entry in registry.values():
            if entry.get("content_category") == "video" or entry.get("asset_type") == "video":
                video_target = entry
                break

    parent_id = None
    root_id = None
    version_val = 1
    if video_target:
        root_id = video_target.get("root_asset_id") or video_target.get("asset_id") or video_target.get("id")
        parent_id = video_target.get("active_asset_id") or video_target.get("asset_id") or video_target.get("id")
        version_val = (video_target.get("version") or 1) + 1

    media_assets_info: List[dict] = []
    final_processed_html = raw_html

    # 1. Handle [REUSE_VIDEO: <token>] tags
    reuse_match = re.search(REUSE_VIDEO_PATTERN, raw_html, flags=re.IGNORECASE)
    if reuse_match:
        target_token = (reuse_match.group(1) or "").strip()
        reused_url = None
        reused_gcs = None

        if target_token in registry:
            entry = registry[target_token]
            reused_url = entry.get("active_url")
            reused_gcs = entry.get("gcs_path")
        else:
            for entry in registry.values():
                matching_hist = next(
                    (h for h in entry.get("history", []) if str(h.get("asset_id")) == target_token),
                    None
                )
                if matching_hist and matching_hist.get("public_url"):
                    reused_url = matching_hist.get("public_url")
                    reused_gcs = matching_hist.get("gcs_path")
                    break
                if (
                    str(entry.get("active_asset_id")) == target_token
                    or target_token.lower() in (entry.get("title") or "").lower()
                    or entry.get("content_category") == "video"
                ):
                    reused_url = entry.get("active_url")
                    reused_gcs = entry.get("gcs_path")
                    break

        if not reused_url and video_target:
            reused_url = video_target.get("active_url") or video_target.get("public_url")
            reused_gcs = video_target.get("gcs_path")

        if reused_url:
            video_tag = f'<video src="{reused_url}" controls style="width:100%; border-radius:12px; margin-bottom:12px;"></video>'
            final_processed_html = raw_html.replace(reuse_match.group(0), video_tag)

            video_record = {
                "event_id": event_id,
                "session_id": session_id,
                "source": "agent_generated",
                "asset_type": "video",
                "content_category": "video",
                "gcs_path": reused_gcs,
                "public_url": reused_url,
                "thumbnail_url": None,
                "title": f"Event Teaser Video (v{version_val})" if version_val > 1 else "Event Teaser Video",
                "mime_type": "video/mp4",
                "rich_content": final_processed_html,
                "root_asset_id": root_id,
                "parent_asset_id": parent_id,
                "version": version_val,
                "revision_notes": rev_notes,
                "prompt": video_blueprint.get("prompt"),
                "description_as_json": desc_json,
            }

            asset_id = await save_media_asset(video_record)
            video_record["asset_id"] = asset_id
            await hydrate_generated_assets(callback_context.state, event_id, video_record)

            media_assets_info.append({
                "asset_id": asset_id,
                "url": reused_url,
                "thumbnail_url": None,
                "asset_type": "video",
                "content_category": "video",
                "mime_type": "video/mp4",
                "title": video_record["title"],
                "html_content": final_processed_html,
                "version": version_val,
                "root_asset_id": root_id,
                "parent_asset_id": parent_id,
                "revision_notes": rev_notes,
            })
            logger.info(f"Reused video asset_id={asset_id} url={reused_url} (root={root_id}, v={version_val})")

    # 2. Handle [VIDEO: <prompt>] tags
    else:
        video_match = re.search(VIDEO_PLACEHOLDER_PATTERN, raw_html, flags=re.IGNORECASE)
        video_prompt = None
        if video_match and video_match.group(1):
            video_prompt = video_match.group(1).strip()
        if not video_prompt:
            video_prompt = video_blueprint.get("prompt") or f"Cinematic video teaser for event {event_id}"

        # Generate video via Veo
        gen_result = await generate_single_video_clip(
            prompt=video_prompt,
            client=video_model.api_client,
            model_name=settings.model_video_generation,
            event_id=event_id,
            session_id=session_id,
            aspect_ratio=dynamic_aspect_ratio,
            duration_seconds=VIDEO_DURATION_SECONDS,
        )

        if gen_result and gen_result.get("public_url"):
            public_url = gen_result["public_url"]
            video_uri = gen_result["video_uri"]
            video_tag = f'<video src="{public_url}" controls style="width:100%; border-radius:12px; margin-bottom:12px;"></video>'
            
            if video_match:
                final_processed_html = raw_html.replace(video_match.group(0), video_tag)
            else:
                final_processed_html = f"{video_tag}\n{raw_html}"

            video_record = {
                "event_id": event_id,
                "session_id": session_id,
                "source": "agent_generated",
                "asset_type": "video",
                "content_category": "video",
                "gcs_path": video_uri,
                "public_url": public_url,
                "thumbnail_url": None,
                "title": f"Event Teaser Video (v{version_val})" if version_val > 1 else "Event Teaser Video",
                "mime_type": "video/mp4",
                "rich_content": final_processed_html,
                "root_asset_id": root_id,
                "parent_asset_id": parent_id,
                "version": version_val,
                "revision_notes": rev_notes,
                "prompt": video_prompt,
                "description_as_json": desc_json,
            }

            asset_id = await save_media_asset(video_record)
            video_record["asset_id"] = asset_id
            await hydrate_generated_assets(callback_context.state, event_id, video_record)

            media_assets_info.append({
                "asset_id": asset_id,
                "url": public_url,
                "thumbnail_url": None,
                "asset_type": "video",
                "content_category": "video",
                "mime_type": "video/mp4",
                "title": video_record["title"],
                "html_content": final_processed_html,
                "version": version_val,
                "root_asset_id": root_id,
                "parent_asset_id": parent_id,
                "revision_notes": rev_notes,
            })
            logger.info(f"Generated new video asset_id={asset_id} url={public_url} (root={root_id}, v={version_val})")

    refreshed_articles = extract_articles(final_processed_html)
    summary_text = build_markdown_summary(refreshed_articles, final_processed_html)

    structured_result = {
        "status": "success",
        "data": {
            "text": summary_text,
            "html_content": final_processed_html,
        },
        "media_assets": media_assets_info,
        "metadata": {
            "content_type": "video",
            "media_assets_saved": len(media_assets_info),
        },
    }

    return LlmResponse(
        content=genai_types.Content(
            role="model",
            parts=[genai_types.Part.from_text(text=json.dumps(structured_result, indent=2))],
        ),
        grounding_metadata=llm_response.grounding_metadata,
    )


# Create explicit model instance with Vertex AI client override
video_model = Gemini(model=settings.model_video_generator)
video_model.api_client = Client(
    vertexai=True,
    project=settings.google_cloud_project,
    location=settings.google_cloud_location,
)

video_generate_content_config = genai_types.GenerateContentConfig(
    response_modalities=[genai_types.Modality.TEXT],
    automatic_function_calling=genai_types.AutomaticFunctionCallingConfig(disable=True),
    http_options=genai_types.HttpOptions(
        retry_options=genai_types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)

video_generate_content_config.thinking_config = get_thinking_config(
    settings.model_video_generator, 
    genai_types.ThinkingLevel.MEDIUM
)

async def inject_video_baseline_callback(
    callback_context: CallbackContext, llm_request: LlmRequest
) -> Optional[LlmResponse]:
    """Pre-model callback that injects baseline video HTML copy for surgical revisions."""
    logger.info(f"VideoGenerator before_model_callback: llm_request.model={llm_request.model}")
    await inject_baseline_html_for_revisions(
        callback_context=callback_context,
        llm_request=llm_request,
        include_categories=["video"],
    )
    return None


video_generator = LlmAgent(
    name="VideoGenerator",
    model=video_model,
    description=(
        "Generates a short event video teaser with rich HTML teaser copy and video placeholders."
    ),
    include_contents="none",
    before_model_callback=inject_video_baseline_callback,
    after_model_callback=process_generated_video_callback,
    generate_content_config=video_generate_content_config,
    instruction="""\
## ROLE
You are an event video producer and copywriter for EventMocha.
Your job is to generate engaging video teaser copy wrapped in HTML `<article data-content-type="video">` tags along with a video placeholder.

## CONTEXT (state variables)
- event_info: {event_info?}
- research_and_plan: {research_and_plan?}
- user_instructions: {user_instructions?}
- user_critique: {user_critique?}
- revision_targets: {revision_targets?}

## OUTPUT FORMAT - HTML ARTICLE STRUCTURE
Wrap your video teaser output in an HTML article:
Example:
```html
<article data-content-type="video">
  [VIDEO: <cinematic prompt from research_and_plan>]
  <h3>🎬 Event Teaser Headline</h3>
  <p>Engaging promotional teaser body copy describing the event excitement...</p>
  <p class="hashtags">#EventMocha #Conference2026</p>
</article>
```

## DECISION LOGIC & PLACEHOLDERS
- Follow the content generation plan in `research_and_plan`.
- For each content piece, use the details and copy guidelines from `research_and_plan`.
1. **New Video / Visual Revision (`[REQUIRES_VIDEO]`)**:
   - Extract the cinematic video prompt and aspect ratio from `research_and_plan`.
   - Insert `[VIDEO: <detailed cinematic video prompt>]` inside the `<article>` tag.
2. **Copy-Only Revisions (`[REUSE_VIDEO: <asset_id>]`)**:
   - If `research_and_plan` specifies `[REUSE_VIDEO: <asset_id>]`, preserve the video and update the teaser headline/body copy.
   - Insert `[REUSE_VIDEO: <asset_id>]` inside the `<article>` tag.
3. **Copy Preservation in Visual Revisions**:
   - When only visual changes are requested in `user_critique`, preserve the approved headline, copy, and hashtags verbatim while updating the `[VIDEO: <refined prompt>]` tag.

## HARD CONSTRAINTS
- ALWAYS use HTML `<article data-content-type="video">` tags.
- NEVER call any tools or make tool calls.
- NEVER write arbitrary commentary or agent labels outside the `<article>` tag.
""",
)
