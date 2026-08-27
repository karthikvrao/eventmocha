"""MultimodalContentCreator — generates rich interleaved copy and visual assets for events.

Outputs HTML <article> tags with [IMAGE: prompt] placeholders. The after_model_callback
intercepts the response, generates images in parallel via Google GenAI, uploads to
Cloud Storage / local storage, creates Firestore media_asset records, and formats the
payload into a structured response for the EventSpace gallery and chat feed.
"""

from platform import platform
import json
import uuid
import asyncio
import logging
import re
from typing import Optional, List
from google.adk.agents import LlmAgent
from google.adk.agents.callback_context import CallbackContext
from google.adk.models import LlmResponse, LlmRequest, Gemini
from google.genai import Client, types as genai_types
from ..config import settings, get_thinking_config

from app.services.firestore_service import (
    save_media_asset,
    gs_to_public_url,
)
from app.utils.constants import THUMBNAIL_MAX_WIDTH, IMAGE_PLACEHOLDER_PATTERN, STANDARD_CONTENT_CATEGORIES, SOCIAL_KEYWORDS
from app.utils.helpers import (
    resize_and_upload_image,
    extract_articles,
    extract_email_drafts,
    build_markdown_summary,
    process_placeholders_with_counter,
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
) -> Optional[bytes]:
    """Generate a single image programmatically using the Google GenAI Client with backoff retry."""
    thinking_config = get_thinking_config(model_name, genai_types.ThinkingLevel.HIGH)
    max_attempts = 3

    for attempt in range(max_attempts):
        try:
            logger.info(f"Generating image programmatically (attempt {attempt + 1}/{max_attempts}) for prompt: {prompt_text[:60]}...")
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
            response = await asyncio.to_thread(
                genai_client.models.generate_content,
                model=model_name,
                contents=(
                    f"Generate a high-quality visual representation strictly based on this description: {prompt_text}. "
                    f"Do NOT invent, assume, or overlay any unmentioned info like host names, venue locations, text overlays, or arbitrary dates."
                ),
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
    """Intercepts the model's HTML response, generates images for placeholders, uploads to storage,
    creates Firestore media assets, and returns a structured JSON payload."""
    if not llm_response.content or not llm_response.content.parts:
        return None

    # 1. Separate text parts (text-only agent response)
    text_chunks: list[str] = []
    for content_part in llm_response.content.parts:
        if content_part.text:
            text_chunks.append(content_part.text)

    if not text_chunks:
        return None

    raw_html = "\n\n".join(text_chunks).strip()
    logger.info(f"process_generated_images_callback: raw_html length={len(raw_html)}. Content:\n{raw_html[:100]}")

    # 2. Context from session state
    session_id = callback_context.session.id if callback_context.session else "unknown_session"
    session_state = callback_context.state or {}
    event_id = session_state.get("event_id", "unknown_event")
    event_info = session_state.get("event_info", {})

    # 3. Extract [IMAGE: prompt] placeholders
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
            )

        generation_tasks = [
            delayed_generate(prompt_item, index * 3.0)
            for index, prompt_item in enumerate(extracted_prompts)
        ]
        task_results = await asyncio.gather(*generation_tasks)
        binary_images = [image_bytes for image_bytes in task_results if image_bytes is not None]

    logger.info(
        f"process_generated_images_callback: generated {len(binary_images)} image(s) programmatically."
    )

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

        asset_id = await save_media_asset({
            "event_id": event_id,
            "session_id": session_id,
            "source": "agent_generated",
            "asset_type": "image" if primary_image else "document",
            "gcs_path": primary_image["full_uri"] if primary_image else None,
            "public_url": primary_image["public_url"] if primary_image else None,
            "thumbnail_url": primary_image["thumbnail_url"] if primary_image else None,
            "content_category": normalized_category,
            "title": clean_title,
            "mime_type": "image/jpeg" if primary_image else "text/html",
            "rich_content": processed_art_html,
            "subject": article_dict.get("subject"),
        })

        media_assets_info.append({
            "asset_id": asset_id,
            "url": primary_image["public_url"] if primary_image else None,
            "thumbnail_url": primary_image["thumbnail_url"] if primary_image else None,
            "asset_type": "image" if primary_image else "document",
            "mime_type": "image/jpeg" if primary_image else "text/html",
            "title": clean_title,
            "content_category": normalized_category,
            "html_content": processed_art_html,
            "subject": article_dict.get("subject"),
        })

    # Save leftover images (Type B posters generated without <article> blocks)
    for index, media_item in enumerate(uploaded_media_records):
        if index in consumed_image_indices:
            continue
            
        asset_id = await save_media_asset({
            "event_id": event_id,
            "session_id": session_id,
            "source": "agent_generated",
            "asset_type": "image",
            "gcs_path": media_item["full_uri"],
            "public_url": media_item["public_url"],
            "thumbnail_url": media_item["thumbnail_url"],
            "content_category": "poster",
            "title": f"Generated Image {index + 1}",
            "mime_type": "image/jpeg",
            "rich_content": f'<img src="{media_item["public_url"]}" style="width:100%">'
        })
        media_assets_info.append({
            "asset_id": asset_id,
            "url": media_item["public_url"],
            "thumbnail_url": media_item["thumbnail_url"],
            "asset_type": "image",
            "title": f"Generated Image {index + 1}",
            "content_category": "poster",
        })

    # 7. Final extraction and response formatting
    final_processed_html, _ = process_placeholders_with_counter(raw_html, image_public_urls, 0)
    
    # Refresh articles list from processed content for drafting
    refreshed_articles = extract_articles(final_processed_html)
    email_drafts = extract_email_drafts(refreshed_articles)
    summary_text = build_markdown_summary(refreshed_articles, final_processed_html)

    structured_response = {
        "status": "success",
        "data": {
            "text": summary_text,
            "html_content": final_processed_html,   # Kept for backward compat in chat
        },
        "media_assets": media_assets_info,
    }

    return LlmResponse(
        content=genai_types.Content(
            role="model",
            parts=[genai_types.Part.from_text(text=json.dumps(structured_response, indent=2))],
        ),
        grounding_metadata=llm_response.grounding_metadata,
    )

async def log_mcc_request_config(
    callback_context: CallbackContext, llm_request: LlmRequest
) -> Optional[LlmResponse]:
    """Logs the config and system instruction sent to the model to help debug image generation."""
    logger.info(f"MCC before_model_callback: llm_request.model={llm_request.model}")
    logger.info(f"MCC before_model_callback: response_modalities={llm_request.config.response_modalities if llm_request.config else None}")
    logger.info(f"MCC before_model_callback: tools={llm_request.config.tools if llm_request.config else None}")
    logger.info(f"MCC before_model_callback: system_instruction={llm_request.config.system_instruction[:100] if llm_request.config else None}")
    
    if llm_request.contents:
        for idx, content in enumerate(llm_request.contents):
            logger.info(f"MCC before_model_callback: content[{idx}] parts={content.parts}")
            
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
    safety_settings=SAFETY_SETTINGS,
)

mcc_generate_content_config.thinking_config = get_thinking_config(
    settings.model_multimodal_content_creator, 
    genai_types.ThinkingLevel.MEDIUM
)

multimodal_content_creator = LlmAgent(
    name="MultimodalContentCreator",
    # Gemini model that supports interleaved text + image output.
    model=mcc_model,
    description=(
        "Generates HTML copy with image placeholders for email invitations, social posts, posters, and banners. "
        "Call once with all requested formats."
    ),
    # Stateless within the pipeline — reads all context from session state.
    include_contents="none",
    before_model_callback=log_mcc_request_config,

    # CRITICAL: enable native image generation + retry on rate-limit (429)
    # NOTE: No FunctionTools here — Gemini rejects tools alongside IMAGE response_modalities.
    # Date context flows in via {current_datetime?} session state variable instead.
    generate_content_config=mcc_generate_content_config,
    instruction="""\
## ROLE
You are an expert event content creator and copywriter.
Your job is to wrap the generated copy for each content piece in HTML `<article>` tags.
For any content piece that requires an image (such as invitations, social posts, posters),
you MUST insert a `[IMAGE: detailed prompt]` placeholder at the correct position.

## REQUIRED RESPONSE STRUCTURE
Your response MUST consist of a single text part containing the HTML `<article>` blocks for all requested content formats (e.g. WhatsApp invite, Instagram story post, poster) with `[IMAGE: detailed prompt]` placeholders. You will NOT generate native images.

## HOW PLACEHOLDERS WORK
For every image required by the plan (marked with `[REQUIRES_IMAGE]` in research_and_plan), look up its specific "Image Generation Prompt" from `research_and_plan`.
Insert a placeholder of the form `[IMAGE: <exact or adapted image prompt>]` inside the HTML at the correct position. Do not write generic placeholders like `[IMAGE]` or `[IMAGE: poster]`. The placeholder MUST contain the full, detailed prompt for the image generator.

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

## CONTENT GENERATION
Follow the content generation plan in research_and_plan.
For each content piece, use the details and copy guidelines from research_and_plan.

## HARD CONSTRAINTS (in priority order)
1. **ALWAYS PLACE DETAILED PROMPTS IN PLACEHOLDERS.** For any content that requires an image, the placeholder MUST look exactly like `[IMAGE: <detailed prompt>]`, where `<detailed prompt>` is the image prompt from the plan. Never omit the prompt.
2. **DO NOT GENERATE NATIVE IMAGES.** You are a text-only model in this run. Do not attempt to generate binary image data parts.
3. **HTML structure**: Wrap each content piece in its own `<article>` tag:
   - Email: `<article data-content-type="email" data-subject="Subject Line">`
   - Poster: `<article data-content-type="poster">`
   - Social post: `<article data-content-type="social_post" data-platform="instagram">`
4. **No hallucinated dates**: Use only dates from event_info. Use current_datetime
   for "today" references. If no event date is provided, use generic phrasing (e.g., "Save the Date", "Coming Soon").
   NEVER fabricate a year, month, or day.
5. **No tool calls**: NEVER call any tools or transfer to any agent.
6. **No agent labels**: Don't write "Poster:", "Email Draft:" etc. in the prose.

## WRITING GUIDELINES
- Use inline CSS in HTML (colors, fonts, layout). No browser defaults.
- Tone: Match event energy. Emojis for casual events; none for corporate/somber.
- Write polished, ready-to-use copy. No filler or placeholder text. Refer to event_info for any event specifics.
- Email content must include a Subject line and full body with CTA.
""",
    after_model_callback=process_generated_images_callback,
)
