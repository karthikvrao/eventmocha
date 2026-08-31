"""MultimodalContentCreator — generates rich interleaved copy and visual assets for events.

Outputs HTML <article> tags with [IMAGE: prompt] placeholders. The after_model_callback
intercepts the response, generates images in parallel via Google GenAI, uploads to
Cloud Storage / local storage, creates Firestore media_asset records, and formats the
payload into a structured response for the EventSpace gallery and chat feed.
"""

import json
import uuid
import asyncio
import logging
import re
from typing import Optional, List, Any
from google.adk.agents import LlmAgent
from google.adk.agents.callback_context import CallbackContext
from google.adk.models import LlmResponse, LlmRequest, Gemini
from google.genai import Client, types as genai_types
from ..config import settings, get_thinking_config

from app.services.firestore_service import (
    save_media_asset,
    gs_to_public_url,
    hydrate_generated_assets,
    get_db_client,
)
from app.utils.constants import THUMBNAIL_MAX_WIDTH, IMAGE_PLACEHOLDER_PATTERN, REUSE_IMAGE_PATTERN, STANDARD_CONTENT_CATEGORIES, SOCIAL_KEYWORDS
from app.utils.helpers import (
    resize_and_upload_image,
    extract_articles,
    extract_email_drafts,
    build_markdown_summary,
    process_placeholders_with_counter,
    extract_planned_media_blueprints,
    fetch_reference_image_bytes,
    inject_baseline_html_for_revisions,
)

logger = logging.getLogger(__name__)

# Maximum images to generate per invocation to avoid rate limits
MAX_IMAGES_PER_CALL = 3

# Safety settings to prevent Vertex AI from blocking creative content generation
SAFETY_SETTINGS = [
    genai_types.SafetySetting(
        category=genai_types.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        threshold=genai_types.HarmBlockThreshold.BLOCK_NONE,
    ),
    genai_types.SafetySetting(
        category=genai_types.HarmCategory.HARM_CATEGORY_HARASSMENT,
        threshold=genai_types.HarmBlockThreshold.BLOCK_NONE,
    ),
    genai_types.SafetySetting(
        category=genai_types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
        threshold=genai_types.HarmBlockThreshold.BLOCK_NONE,
    ),
    genai_types.SafetySetting(
        category=genai_types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
        threshold=genai_types.HarmBlockThreshold.BLOCK_NONE,
    ),
    genai_types.SafetySetting(
        category=genai_types.HarmCategory.HARM_CATEGORY_CIVIC_INTEGRITY,
        threshold=genai_types.HarmBlockThreshold.BLOCK_NONE,
    ),
]


async def generate_single_image(
    prompt_text: str,
    genai_client: Client,
    model_name: str,
    safety_settings: Optional[List[genai_types.SafetySetting]] = None,
    reference_image_bytes: Optional[bytes] = None,
) -> Optional[bytes]:
    """Generate a single image programmatically using Google GenAI Client with optional reference image grounding."""
    thinking_config = get_thinking_config(model_name, genai_types.ThinkingLevel.HIGH)
    max_attempts = 3

    for attempt in range(max_attempts):
        try:
            logger.info(
                f"Generating image programmatically (attempt {attempt + 1}/{max_attempts}, "
                f"has_ref={reference_image_bytes is not None}) for prompt: {prompt_text[:60]}..."
            )
            generate_content_config = genai_types.GenerateContentConfig(
                response_modalities=[genai_types.Modality.IMAGE],
                safety_settings=safety_settings,
                automatic_function_calling=genai_types.AutomaticFunctionCallingConfig(disable=True),
                thinking_config=thinking_config,
                http_options=genai_types.HttpOptions(
                    retry_options=genai_types.HttpRetryOptions(
                        initial_delay=3.0,
                        max_delay=30.0,
                        attempts=3,
                        http_status_codes=[408, 429, 500, 502, 503, 504],
                    )
                ),
            )

            contents_list: list[Any] = []
            if reference_image_bytes:
                contents_list.append(genai_types.Part.from_bytes(data=reference_image_bytes, mime_type="image/jpeg"))
                contents_list.append(
                    f"Generate a revised high-quality visual representation strictly preserving the core subject and layout "
                    f"from the reference image while incorporating these requested updates: {prompt_text}. "
                    f"Do NOT invent, assume, or overlay unmentioned host names, venue locations, arbitrary dates, or random text."
                )
            else:
                contents_list.append(
                    f"Generate a high-quality visual representation strictly based on this description: {prompt_text}. "
                    f"Do NOT invent, assume, or overlay any unmentioned info like host names, venue locations, text overlays, or arbitrary dates."
                )

            response = await asyncio.to_thread(
                genai_client.models.generate_content,
                model=model_name,
                contents=contents_list if len(contents_list) > 1 else contents_list[0],
                config=generate_content_config,
            )
            if response.candidates and response.candidates[0].content and response.candidates[0].content.parts:
                for content_part in response.candidates[0].content.parts:
                    if content_part.inline_data and content_part.inline_data.data:
                        logger.info(f"Successfully generated image of size {len(content_part.inline_data.data)} bytes for prompt: {prompt_text[:50]}...")
                        return content_part.inline_data.data
            logger.warning(f"No image bytes returned in response for prompt: {prompt_text[:50]}...")
            return None
        except Exception as image_err:
            err_str = str(image_err)
            is_rate_limit = "429" in err_str or "RESOURCE_EXHAUSTED" in err_str
            if is_rate_limit and attempt < max_attempts - 1:
                backoff_sec = (2 ** attempt) * 4.0 + 1.0  # 5.0s, 9.0s
                logger.warning(f"Image generation 429 rate limit hit. Backing off for {backoff_sec:.1f}s before retry. Error: {image_err}")
                await asyncio.sleep(backoff_sec)
                continue
            logger.error(f"Error generating image for prompt '{prompt_text[:50]}...': {image_err}", exc_info=True)
            return None
    return None


# ---------------------------------------------------------------------------
# After-model callback
# ---------------------------------------------------------------------------

async def process_generated_images_callback(
    callback_context: CallbackContext, llm_response: LlmResponse
) -> Optional[LlmResponse]:
    """Callback triggered after MultimodalContentCreator produces HTML with image placeholders.

    1. Checks session state for 'generated_assets' and 'revision_targets'.
    2. Resolves and replaces [REUSE_IMAGE: <asset_id>] with <img> tags using existing image URLs (skipping Imagen).
    3. Extracts remaining [IMAGE: prompt] placeholders from HTML.
    4. Calls generate_single_image concurrently to produce binary image data via Imagen.
    5. Uploads generated images & thumbnails to Google Cloud Storage.
    6. Replaces [IMAGE: ...] placeholders with <img> tags using the public URLs.
    7. Creates / updates versioned MediaAsset records in Firestore and updates session state.
    """
    if not llm_response.content or not llm_response.content.parts:
        return None

    # 1. Separate text parts (text-only agent response)
    text_chunks: list[str] = []
    for content_part in llm_response.content.parts:
        if getattr(content_part, "text", None):
            text_chunks.append(content_part.text)

    if not text_chunks:
        return None

    raw_html = "\n\n".join(text_chunks).strip()
    # logger.info(f"process_generated_images_callback: raw_html length={len(raw_html)}. Content:\n{raw_html[:100]}")
    logger.info(f"process_generated_images_callback: raw_html length={len(raw_html)}. Content:\n{raw_html}")

    session_state = callback_context.state or {}
    event_id = session_state.get("event_id", "unknown_event")
    session_id = session_state.get("session_id", "unknown_session")
    event_info = session_state.get("event_info", {})
    research_and_plan = session_state.get("research_and_plan", "")
    revision_targets = session_state.get("revision_targets") or []
    user_critique = session_state.get("user_critique")
    registry = session_state.get("generated_assets", {})
    if not isinstance(registry, dict):
        registry = {}

    # Extract structured blueprints from RAP's output
    planned_blueprints = extract_planned_media_blueprints(research_and_plan)

    # 2. Handle [REUSE_IMAGE: <token>] tags
    for reuse_match in re.finditer(REUSE_IMAGE_PATTERN, raw_html, flags=re.IGNORECASE):
        target_token = reuse_match.group(1).strip()
        reused_url = None
        reused_title = None

        # Look up in registry
        if target_token in registry:
            entry = registry[target_token]
            reused_url = entry.get("active_url")
            reused_title = entry.get("title")
        else:
            for entry in registry.values():
                # Check if target_token matches a specific historical version
                matching_history_item = next(
                    (h for h in entry.get("history", []) if str(h.get("asset_id")) == target_token),
                    None
                )
                if matching_history_item and matching_history_item.get("public_url"):
                    reused_url = matching_history_item.get("public_url")
                    reused_title = matching_history_item.get("title")
                    break

                # Check if target_token matches active_asset_id, title, or category
                if (
                    str(entry.get("active_asset_id")) == target_token
                    or target_token.lower() == (entry.get("title") or "").lower()
                    or target_token.lower() in (entry.get("title") or "").lower()
                    or target_token.lower() == (entry.get("content_category") or "").lower()
                ):
                    reused_url = entry.get("active_url")
                    reused_title = entry.get("title")
                    break

        if reused_url:
            clean_alt = reused_title or "Event Visual"
            img_tag = f'<img src="{reused_url}" alt="{clean_alt}" style="width:100%; border-radius:12px; margin-bottom:12px;" />'
            raw_html = raw_html.replace(reuse_match.group(0), img_tag)
            logger.info(f"Replaced [REUSE_IMAGE: {target_token}] with versioned image URL: {reused_url}")

    # 3. Extract remaining [IMAGE: prompt] placeholders
    event_name = event_info.get("name", "Event") if isinstance(event_info, dict) else "Event"
    event_theme = event_info.get("theme") if isinstance(event_info, dict) else None
    event_desc = event_info.get("description") if isinstance(event_info, dict) else None

    if event_theme:
        fallback_prompt = f"A high-quality graphic representation for '{event_name}' with a '{event_theme}' theme"
    elif event_desc:
        fallback_prompt = f"A high-quality visual representation for '{event_name}'. Description: {event_desc}"
    else:
        fallback_prompt = f"A high-quality graphic visual for the event '{event_name}'"

    extracted_prompts: List[str] = []
    for prompt_match in re.findall(IMAGE_PLACEHOLDER_PATTERN, raw_html, flags=re.IGNORECASE):
        prompt_description = prompt_match.strip() if prompt_match else fallback_prompt
        extracted_prompts.append(prompt_description)

    # Cap to MAX_IMAGES_PER_CALL to avoid rate limit or quota exhaustion
    extracted_prompts = extracted_prompts[:MAX_IMAGES_PER_CALL]
    logger.info(f"Extracted {len(extracted_prompts)} image prompt(s) from placeholders: {extracted_prompts}")

    # Check if we have a parent reference image to condition upon for visual revisions
    reference_image_bytes = None
    visual_targets = [
        t for t in revision_targets 
        if t.get("asset_type") == "image" or (t.get("public_url") and t.get("asset_type") != "video")
    ]
    if user_critique and visual_targets:
        reference_image_bytes = await fetch_reference_image_bytes(visual_targets[0])
        if reference_image_bytes:
            logger.info(f"Fetched reference image bytes ({len(reference_image_bytes)} bytes) for visual revision")

    # 4. Generate images concurrently with staggered 3.0s delay to prevent quota exhaustion
    binary_images: List[bytes] = []
    if extracted_prompts:
        async def delayed_generate(prompt_text: str, delay_seconds: float) -> Optional[bytes]:
            if delay_seconds > 0:
                await asyncio.sleep(delay_seconds)
            return await generate_single_image(
                prompt_text,
                mcc_model.api_client,
                settings.model_image_generation,
                SAFETY_SETTINGS,
                reference_image_bytes=reference_image_bytes,
            )

        generation_tasks = [
            delayed_generate(prompt_item, index * 3.0)
            for index, prompt_item in enumerate(extracted_prompts)
        ]
        task_results = await asyncio.gather(*generation_tasks)
        binary_images = [image_bytes for image_bytes in task_results if image_bytes is not None]

    logger.info(f"process_generated_images_callback: generated {len(binary_images)} image(s) programmatically.")

    # 5. Upload images & generate thumbnails
    image_public_urls: List[str] = []
    uploaded_media_records: List[dict] = []
    for image_index, image_bytes in enumerate(binary_images):
        try:
            file_identifier = f"gen_{uuid.uuid4().hex[:8]}"

            # Upload full-size image to GCS (offload blocking I/O to thread)
            full_uri = await asyncio.to_thread(
                resize_and_upload_image,
                image_bytes,
                dest_prefix=f"generated/{event_id}/{session_id}",
                filename=f"{file_identifier}.jpg",
            )

            # Upload thumbnail to GCS
            thumb_uri = await asyncio.to_thread(
                resize_and_upload_image,
                image_bytes,
                dest_prefix=f"thumbnails/{event_id}/{session_id}",
                max_width=THUMBNAIL_MAX_WIDTH,
                filename=f"{file_identifier}_thumb.jpg",
            )

            public_url = gs_to_public_url(full_uri)
            image_public_urls.append(public_url)
            uploaded_media_records.append({
                "full_uri": full_uri,
                "public_url": public_url,
                "thumb_uri": thumb_uri,
                "thumbnail_url": gs_to_public_url(thumb_uri),
            })
        except Exception as upload_err:
            logger.error(f"Failed to upload generated image {image_index}: {upload_err}")

    # 6. Process HTML <article> elements and map assets
    parsed_articles = extract_articles(raw_html)
    media_assets_info: List[dict] = []
    consumed_image_indices = set()
    image_counter = 0

    # Process each article as a separate asset
    for article_dict in parsed_articles:
        # Resolve placeholders in this article using the global sequence of URLs
        processed_art_html, media_titles = process_placeholders_with_counter(
            article_dict["html"], image_public_urls, image_counter
        )
        
        # Determine which images were used in this article
        used_image_count = len(media_titles)
        article_indices = list(range(image_counter, image_counter + used_image_count))
        image_counter += used_image_count
        consumed_image_indices.update(article_indices)

        # Primary image for the card is the first one in the article (if any)
        primary_image = uploaded_media_records[article_indices[0]] if article_indices else None
        
        content_type = article_dict.get("content_type", "unknown")
        platform_name = article_dict.get("platform")
        
        # Normalize category to match frontend UI filter types
        normalized_category = content_type
        if content_type not in STANDARD_CONTENT_CATEGORIES:
            if any(keyword in content_type.lower() for keyword in SOCIAL_KEYWORDS):
                normalized_category = "social_post"
            elif "banner" in content_type.lower():
                normalized_category = "poster"

        if content_type == "email":
            clean_title = article_dict.get("subject") or "Email Invitation"
        elif content_type == "social_post" or normalized_category == "social_post":
            # If platform is whatsapp or content type is whatsapp_invite, title nicely
            if "whatsapp" in content_type.lower() or (platform_name and "whatsapp" in platform_name.lower()):
                clean_title = "WhatsApp Invite"
            else:
                clean_title = f"{platform_name.capitalize()} Post" if platform_name else "Social Post"
        elif content_type == "poster" or normalized_category == "poster":
            clean_title = "Poster"
        else:
            clean_title = f"Generated {content_type.replace('_', ' ').capitalize()}"

        # 1. Match planned blueprint from RAP (by slugified title first, then category fallback)
        slug_title = re.sub(r"[^a-z0-9]+", "_", clean_title.lower()).strip("_")
        cat_blueprint = (
            planned_blueprints.get("by_title", {}).get(slug_title)
            or planned_blueprints.get("by_category", {}).get(normalized_category, {})
        )
        desc_json = cat_blueprint.get("description_as_json")
        prompt_text = cat_blueprint.get("prompt")
        rev_notes = cat_blueprint.get("revision_notes")

        # 2. Resolve version lineage (root_asset_id, parent_asset_id, and incremented version)
        parent_id = None
        root_id = None
        version_val = 1

        # Search for predecessor target in staged revision_targets (explicit user selection or staged critique)
        matching_target = None
        for item in revision_targets:
            target_title = (item.get("title") or "").lower()
            target_cat = (item.get("content_category") or "").lower()
            target_type = (item.get("asset_type") or "").lower()
            if target_title == clean_title.lower() or (platform_name and platform_name.lower() in target_title):
                matching_target = item
                break
            elif target_cat == normalized_category or target_type == normalized_category:
                matching_target = item
                break

        # Fallback: search active session registry if revision notes or critique are active
        if not matching_target and (user_critique or rev_notes):
            for entry in registry.values():
                entry_title = (entry.get("title") or "").lower()
                entry_cat = (entry.get("content_category") or "").lower()
                if entry_title == clean_title.lower():
                    matching_target = entry
                    break
                elif entry_cat == normalized_category:
                    matching_target = entry
                    break

        # If a predecessor exists, establish lineage links and increment version number
        if matching_target:
            root_id = matching_target.get("root_asset_id") or matching_target.get("asset_id") or matching_target.get("id")
            parent_id = matching_target.get("active_asset_id") or matching_target.get("asset_id") or matching_target.get("id")
            version_val = (matching_target.get("version") or 1) + 1

        # 3. Check for image reuse in text-only revisions (no new image generated)
        reused_public_url = None
        reused_thumb_url = None
        reused_gcs_path = None
        if not primary_image and matching_target and (matching_target.get("active_url") or matching_target.get("public_url")):
            reused_public_url = matching_target.get("active_url") or matching_target.get("public_url")
            reused_thumb_url = matching_target.get("active_thumbnail_url") or matching_target.get("thumbnail_url")
            reused_gcs_path = matching_target.get("gcs_path")

        asset_record_data = {
            "event_id": event_id,
            "session_id": session_id,
            "source": "agent_generated",
            "asset_type": "image" if (primary_image or reused_public_url) else "document",
            "gcs_path": primary_image["full_uri"] if primary_image else reused_gcs_path,
            "public_url": primary_image["public_url"] if primary_image else reused_public_url,
            "thumbnail_url": primary_image["thumbnail_url"] if primary_image else reused_thumb_url,
            "content_category": normalized_category,
            "title": clean_title,
            "mime_type": "image/jpeg" if (primary_image or reused_public_url) else "text/html",
            "rich_content": processed_art_html,
            "subject": article_dict.get("subject"),
            "root_asset_id": root_id,
            "parent_asset_id": parent_id,
            "version": version_val,
            "revision_notes": rev_notes,
            "prompt": prompt_text,
            "description_as_json": desc_json,
        }

        asset_id = await save_media_asset(asset_record_data)
        asset_record_data["asset_id"] = asset_id

        # Update session state registry
        await hydrate_generated_assets(callback_context.state, event_id, asset_record_data)

        media_assets_info.append({
            "asset_id": asset_id,
            "url": asset_record_data["public_url"],
            "thumbnail_url": asset_record_data["thumbnail_url"],
            "asset_type": asset_record_data["asset_type"],
            "mime_type": asset_record_data["mime_type"],
            "title": clean_title,
            "content_category": normalized_category,
            "html_content": processed_art_html,
            "subject": article_dict.get("subject"),
            "version": version_val,
            "root_asset_id": root_id,
            "parent_asset_id": parent_id,
            "revision_notes": rev_notes,
        })

    # Save leftover images (Type B posters generated without <article> blocks)
    for index, media_item in enumerate(uploaded_media_records):
        if index in consumed_image_indices:
            continue
        poster_blueprint = planned_blueprints.get("by_category", {}).get("poster", {})
        leftover_matching_target = next(
            (item for item in revision_targets if item.get("content_category") == "poster" or item.get("asset_type") == "image"),
            None
        )
        if not leftover_matching_target and (user_critique or poster_blueprint.get("revision_notes")):
            for entry in registry.values():
                if entry.get("content_category") == "poster":
                    leftover_matching_target = entry
                    break
        
        leftover_parent_id = None
        leftover_root_id = None
        leftover_version = 1
        leftover_rev_notes = poster_blueprint.get("revision_notes")

        if leftover_matching_target:
            leftover_root_id = leftover_matching_target.get("root_asset_id") or leftover_matching_target.get("asset_id") or leftover_matching_target.get("id")
            leftover_parent_id = leftover_matching_target.get("active_asset_id") or leftover_matching_target.get("asset_id") or leftover_matching_target.get("id")
            leftover_version = (leftover_matching_target.get("version") or 1) + 1

        leftover_data = {
            "event_id": event_id,
            "session_id": session_id,
            "source": "agent_generated",
            "asset_type": "image",
            "gcs_path": media_item["full_uri"],
            "public_url": media_item["public_url"],
            "thumbnail_url": media_item["thumbnail_url"],
            "content_category": "poster",
            "title": f"Poster (v{leftover_version})" if leftover_version > 1 else f"Poster {index + 1}",
            "mime_type": "image/jpeg",
            "rich_content": f'<img src="{media_item["public_url"]}" style="width:100%">',
            "root_asset_id": leftover_root_id,
            "parent_asset_id": leftover_parent_id,
            "version": leftover_version,
            "revision_notes": leftover_rev_notes,
            "prompt": poster_blueprint.get("prompt"),
            "description_as_json": poster_blueprint.get("description_as_json"),
        }
        leftover_id = await save_media_asset(leftover_data)
        leftover_data["asset_id"] = leftover_id
        await hydrate_generated_assets(callback_context.state, event_id, leftover_data)

        media_assets_info.append({
            "asset_id": leftover_id,
            "url": media_item["public_url"],
            "thumbnail_url": media_item["thumbnail_url"],
            "asset_type": "image",
            "mime_type": "image/jpeg",
            "title": leftover_data["title"],
            "content_category": "poster",
            "html_content": leftover_data["rich_content"],
            "version": leftover_version,
            "root_asset_id": leftover_root_id,
            "parent_asset_id": leftover_parent_id,
            "revision_notes": leftover_rev_notes,
        })

    # 7. Final extraction and response formatting
    final_processed_html, _ = process_placeholders_with_counter(raw_html, image_public_urls, 0)
    for art_idx, art in enumerate(parsed_articles):
        if art_idx < len(media_assets_info):
            art_html = media_assets_info[art_idx]["html_content"]
            final_processed_html = final_processed_html.replace(art["html"], art_html)

    # Refresh articles list from processed content for drafting & summary
    refreshed_articles = extract_articles(final_processed_html)
    email_drafts = extract_email_drafts(refreshed_articles)
    summary_text = build_markdown_summary(refreshed_articles, final_processed_html)

    structured_result = {
        "status": "success",
        "data": {
            "text": summary_text,
            "html_content": final_processed_html,
            "email_drafts": email_drafts,
        },
        "media_assets": media_assets_info,
        "metadata": {
            "images_generated": len(binary_images),
            "articles_processed": len(parsed_articles),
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

async def inject_baseline_html_for_revisions_callback(
    callback_context: CallbackContext, llm_request: LlmRequest
) -> Optional[LlmResponse]:
    """Pre-model callback that injects baseline HTML for surgical copy revisions.

    Iterates over staged `revision_targets` in session state, retrieves `rich_content`
    (from state or Firestore), and appends an unambiguous 1:1 mapped baseline block
    to `llm_request.contents`.
    """
    logger.info(f"MCC before_model_callback: llm_request.model={llm_request.model}")
    #  Uncomment below lines for debugging
    logger.info(f"MCC before_model_callback: response_modalities={llm_request.config.response_modalities if llm_request.config else None}")
    logger.info(f"MCC before_model_callback: tools={llm_request.config.tools if llm_request.config else None}")
    # logger.info(f"MCC before_model_callback: system_instruction={llm_request.config.system_instruction[:100] if llm_request.config else None}")
    logger.info(f"MCC before_model_callback: system_instruction={llm_request.config.system_instruction if llm_request.config else None}")
    if llm_request.contents:
        for idx, content in enumerate(llm_request.contents):
            logger.info(f"MCC before_model_callback: content[{idx}] parts={content.parts}")
    #  Uncomment above lines for debugging

    await inject_baseline_html_for_revisions(
        callback_context=callback_context,
        llm_request=llm_request,
        exclude_categories=["video"],
    )
    return None


# Create explicit model instance with Vertex AI client override
mcc_model = Gemini(model=settings.model_multimodal_content_creator)
mcc_model.api_client = Client(
    vertexai=True,
    project=settings.google_cloud_project,
    location=settings.google_cloud_location,
)

mcc_generate_content_config = genai_types.GenerateContentConfig(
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
    safety_settings=SAFETY_SETTINGS,
)

mcc_generate_content_config.thinking_config = get_thinking_config(
    settings.model_multimodal_content_creator, 
    genai_types.ThinkingLevel.MEDIUM
)

multimodal_content_creator = LlmAgent(
    name="MultimodalContentCreator",
    # Gemini model producing rich HTML with image placeholders
    model=mcc_model,
    description=(
        "Generates marketing content (invitations, social posts, posters) "
        "with rich HTML copy and image placeholders. Call once with all requested formats."
    ),
    # Stateless within the pipeline — reads all context from session state.
    include_contents="none",
    before_model_callback=inject_baseline_html_for_revisions_callback,
    after_model_callback=process_generated_images_callback,

    # CRITICAL: enable native image generation + retry on rate-limit (429)
    # NOTE: No FunctionTools here — Gemini rejects tools alongside IMAGE response_modalities.
    # Date context flows in via {current_datetime?} session state variable instead.
    generate_content_config=mcc_generate_content_config,
    instruction="""\
## ROLE
You are an expert event content creator and copywriter.
Your job is to wrap the generated copy for each content piece in HTML `<article>` tags.
- For new visuals or visual revisions, insert a `[IMAGE: detailed prompt]` placeholder.
- For copy-only revisions where an image already exists, insert `[REUSE_IMAGE: <asset_id>]`.

## REQUIRED RESPONSE STRUCTURE
Your response MUST consist of a single text part containing the HTML `<article>` blocks for all requested content formats (e.g. WhatsApp invite, Instagram story post, poster, email invitation) with `[IMAGE: detailed prompt]` or `[REUSE_IMAGE: asset_id]` placeholders. You will NOT generate binary images directly.

## HOW PLACEHOLDERS WORK
1. **New Visuals / Visual Revisions (`[REQUIRES_IMAGE]`)**:
   Look up its specific "Image Generation Prompt" from `research_and_plan`.
   Insert a placeholder of the form `[IMAGE: <exact or adapted image prompt>]` inside the HTML at the correct position.
   Do not write generic placeholders like `[IMAGE]` or `[IMAGE: poster]`.
   The placeholder MUST contain the full, detailed prompt for the image generator.

2. **Copy-Only Revisions (`[REUSE_IMAGE: asset_id]`)**:
   When `research_and_plan` marks a format with `[REUSE_IMAGE: <asset_id>]`, insert `[REUSE_IMAGE: <asset_id>]` where the image belongs in the HTML.
   Do not insert `[IMAGE: ...]`.

Example:
<article data-content-type="social_post" data-platform="instagram">
  [IMAGE: A vibrant, festive illustration of Ananya in a dazzling Bollywood-inspired outfit, posing joyfully amidst fairy lights...]
  <p style="font-family: sans-serif; color: #FFD700; text-align: center;">
    You're invited! 🎉 Join us for an unforgettable night...
  </p>
</article>

## CONTEXT (state variables)
- event_info: {event_info?}
- research_and_plan: {research_and_plan?}
- user_instructions: {user_instructions?}
- current_datetime: {current_datetime?}
- user_critique: {user_critique?}
- revision_targets: {revision_targets?}

## CONTENT GENERATION & REVISION RULES
1. Follow the content generation plan in `research_and_plan`.
2. For each content piece, use the details and copy guidelines from `research_and_plan`.
3. **Copy Preservation in Visual Revisions**: When revising content where only visual changes are requested in `user_critique`, preserve the existing approved headline, body copy, and hashtags etc. intact. Only update the `[IMAGE: <refined prompt>]` tag.

## HARD CONSTRAINTS (in priority order)
1. **ALWAYS PLACE DETAILED PROMPTS IN PLACEHOLDERS.** For new or visually revised content, use `[IMAGE: <detailed prompt>]`. Never omit the prompt.
2. **USE REUSE TAGS FOR COPY REVISIONS.** If an existing image is reused, use `[REUSE_IMAGE: <asset_id>]`.
3. **DO NOT GENERATE NATIVE IMAGES.** You are a text-only model in this run. Do not attempt to generate binary image data parts.
4. **HTML structure**: Wrap each content piece in its own `<article>` tag:
   - Email: `<article data-content-type="email" data-subject="Subject Line">`
   - Poster: `<article data-content-type="poster">`
   - Social post: `<article data-content-type="social_post" data-platform="instagram">`
5. **No hallucinated dates**: Use only dates from event_info. Use current_datetime for "today" references.  If no event date is provided, use generic phrasing (e.g., "Coming Soon").
6. **No tool calls**: NEVER call any tools or transfer to any agent.
7. **No agent labels**: Don't write "Poster:", "Email Draft:" etc. in the prose.

## WRITING GUIDELINES
- Use inline CSS in HTML (colors, fonts, layout). No browser defaults.
- Tone: Match event energy. Emojis for casual events; none for corporate/somber.
- Write polished, ready-to-use copy. No filler or placeholder text.
- Email content must include a Subject line and full body with CTA.
""",
)
