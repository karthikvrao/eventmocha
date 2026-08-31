import re
import io
import json
import uuid
import asyncio
import logging
from html import escape as html_escape
from typing import Optional, List, Dict, Any
from PIL import Image
from google.genai import types
from app.services.storage_service import storage_svc
from app.services.firestore_service import gs_to_public_url, get_db_client
from app.utils.constants import (
    IMAGE_MAX_WIDTH,
    IMAGE_JPEG_QUALITY,
    THUMBNAIL_MAX_WIDTH,
    IMAGE_PLACEHOLDER_PATTERN,
)

logger = logging.getLogger(__name__)


def resize_and_upload_image(
    image_bytes: bytes,
    dest_prefix: str,
    max_width: int = IMAGE_MAX_WIDTH,
    quality: int = IMAGE_JPEG_QUALITY,
    filename: Optional[str] = None,
) -> str:
    """Resize raw image bytes to max_width, upload to GCS/local storage, and return the URI.

    This is a general-purpose helper used for:
      - Full-size uploads (max_width=1024, dest_prefix="generated/{session}/")
      - Thumbnail generation (max_width=200, dest_prefix="thumbnails/{session}/")

    Args:
        image_bytes: Raw image bytes (JPEG, PNG, etc.).
        dest_prefix: GCS path prefix — e.g. "generated/{session_id}/".
        max_width: Maximum width in pixels; aspect ratio is preserved.
        quality: JPEG compression quality (1–100).
        filename: Optional filename; auto-generated if omitted.

    Returns:
        The GCS URI (gs://...) or local:// URI of the uploaded image.
    """
    image = Image.open(io.BytesIO(image_bytes))

    # Convert to RGB if needed (handles RGBA, palette modes)
    if image.mode in ("RGBA", "P"):
        image = image.convert("RGB")

    # Only downscale — never upscale
    if image.width > max_width:
        ratio = max_width / image.width
        new_size = (max_width, int(image.height * ratio))
        image = image.resize(new_size, Image.Resampling.LANCZOS)

    out_io = io.BytesIO()
    image.save(out_io, format="JPEG", quality=quality)
    resized_bytes = out_io.getvalue()

    if not filename:
        filename = f"img_{uuid.uuid4().hex[:8]}.jpg"

    dest_path = f"{dest_prefix.rstrip('/')}/{filename}"
    return storage_svc.upload_bytes(resized_bytes, dest_path, "image/jpeg")


def process_image(gs_uri: str) -> types.Part:
    """Downloads an image from GCS/local, resizes to max width, re-uploads, and returns a Part."""
    try:
        image_bytes = storage_svc.download_as_bytes(gs_uri)
        image = Image.open(io.BytesIO(image_bytes))
        
        if image.mode in ("RGBA", "P"):
            image = image.convert("RGB")
            
        if image.width > IMAGE_MAX_WIDTH:
            ratio = IMAGE_MAX_WIDTH / image.width
            new_size = (IMAGE_MAX_WIDTH, int(image.height * ratio))
            image = image.resize(new_size, Image.Resampling.LANCZOS)
            
        out_io = io.BytesIO()
        image.save(out_io, format="JPEG", quality=IMAGE_JPEG_QUALITY)
        resized_bytes = out_io.getvalue()
        
        path_parts = gs_uri.replace("gs://", "").split("/", 1)
        if len(path_parts) > 1:
            blob_path = path_parts[1]
            dest_path = blob_path.replace("originals/", "resized/", 1)
        else:
            dest_path = f"resized/image_{int(asyncio.get_event_loop().time())}.jpg"
            
        resized_uri = storage_svc.upload_bytes(resized_bytes, dest_path, "image/jpeg")
        return types.Part.from_uri(file_uri=resized_uri, mime_type="image/jpeg")
    except Exception as process_err:
        logger.error(f"Image processing failed for {gs_uri}: {process_err}")
        # Fallback to the original URI
        return types.Part.from_uri(file_uri=gs_uri, mime_type="image/jpeg")


# ---------------------------------------------------------------------------
# HTML Parsing & Content Helpers
# ---------------------------------------------------------------------------

def extract_articles(html: str) -> List[Dict]:
    """Parse <article data-content-type="..."> blocks from the model's HTML output."""
    pattern = r'<article\s+([^>]*)>(.*?)</article>'
    articles = []
    for match in re.finditer(pattern, html, re.DOTALL):
        attrs_str, inner_html = match.group(1), match.group(2)
        # Parse data-* attributes from the opening tag
        attrs = dict(re.findall(r'data-([\w-]+)="([^"]*)"', attrs_str))
        articles.append({
            "content_type": attrs.get("content-type", "unknown"),
            "subject": attrs.get("subject"),
            "platform": attrs.get("platform"),
            "html": inner_html.strip(),
            "full_match": match.group(0),
        })
    return articles


def extract_email_drafts(articles: List[Dict]) -> List[Dict]:
    """Build EmailDraftDetails-compatible dicts from parsed email articles."""
    drafts = []
    for article_dict in articles:
        if article_dict["content_type"] != "email":
            continue

        subject = article_dict.get("subject")
        if not subject:
            h1_match = re.search(r'<h1[^>]*>(.*?)</h1>', article_dict["html"], re.DOTALL)
            if h1_match:
                subject = re.sub(r'<[^>]+>', '', h1_match.group(1)).strip()

        if subject:
            drafts.append({
                "subject": subject,
                "body": article_dict["html"],
                "to": None,
                "cc": None,
                "bcc": None,
                "thread_id": None,
            })
    return drafts


def replace_gcs_urls_with_public(text: str) -> str:
    """Find gs:// URLs in markdown/HTML text and replace with public URLs."""
    # Pattern captures bucket name (group 1) and blob path (group 2),
    # stopping at whitespace, quotes, angle brackets, or closing brackets.
    pattern = r"gs://([a-z0-9][a-z0-9._-]{1,61}[a-z0-9])/([^\s\)\"\'>\]]+)"
    
    def replace_match(match):
        return gs_to_public_url(match.group(0))
        
    return re.sub(pattern, replace_match, text)


def build_markdown_summary(articles: List[Dict], fallback_text: str) -> str:
    """Build a short markdown summary for the chat bubble from parsed articles."""
    if not articles:
        return fallback_text

    lines = []
    for article_dict in articles:
        content_type = article_dict["content_type"]
        if content_type == "email":
            lines.append(f"✉️ **Email invitation** — Subject: *{article_dict.get('subject', 'N/A')}*")
        elif content_type == "social_post":
            platform = article_dict.get("platform", "social media")
            lines.append(f"📱 **{platform.capitalize()} post** created")
        elif content_type == "poster":
            lines.append("🎨 **Poster / banner** generated")
        else:
            lines.append(f"📄 **{content_type}** content created")

    return "\n".join(lines)


def process_placeholders(html: str, media_uris: List[str]) -> tuple[str, List[str]]:
    """Replaces [IMAGE: label] or [IMAGE] with <img> tags and returns titles.
    
    Returns:
        (processed_html, media_titles)
    """
    pattern = IMAGE_PLACEHOLDER_PATTERN
    media_titles = []
    
    def replacer(match):
        idx = len(media_titles)
        if idx >= len(media_uris):
            return match.group(0) # Keep placeholder if we ran out of images
            
        label = (match.group(1) or "").strip()
        media_titles.append(label or None) # Use None for generic [IMAGE]
        
        # Escape label and URL to prevent XSS via model-generated content
        safe_label = html_escape(label or "Event image", quote=True)
        safe_url = html_escape(media_uris[idx], quote=True)
        return f'<img src="{safe_url}" alt="{safe_label}" style="width:100%; height:auto; border-radius:12px; margin:1rem 0;">'

    processed_html = re.sub(pattern, replacer, html, flags=re.IGNORECASE)
    
    # Pad media_titles if there are more images than placeholders
    while len(media_titles) < len(media_uris):
        media_titles.append(None)
        
    return processed_html, media_titles


def process_placeholders_with_counter(html: str, media_uris: List[str], start_idx: int) -> tuple[str, List[str]]:
    """Helper to process placeholders for a specific article starting from a specific index."""
    pattern = IMAGE_PLACEHOLDER_PATTERN
    media_titles = []
    local_counter = [start_idx]
    
    def replacer(match):
        idx = local_counter[0]
        local_counter[0] += 1
        if idx >= len(media_uris):
            return "" # Remove placeholder if we ran out of images

        label = (match.group(1) or "").strip()
        media_titles.append(label or None)
        
        safe_url = html_escape(media_uris[idx], quote=True)
        safe_label = html_escape(label or "Event image", quote=True)
        return f'<img src="{safe_url}" alt="{safe_label}" style="width:100%; height:auto; border-radius:12px; margin:1rem 0;">'

    processed_html = re.sub(pattern, replacer, html, flags=re.IGNORECASE)
    return processed_html, media_titles


def strip_markdown_fences(text: str) -> str:
    """Robustly extracts JSON from a string that may contain markdown fences.

    Tries three strategies in order:
    1. Content inside explicit ```json ... ``` code blocks.
    2. First { ... } pair found via brute-force regex.
    3. Manual fence stripping for simple ```-wrapped responses.

    Returns the extracted string (which should be valid JSON if the model
    produced well-formed output).
    """
    text = text.strip()

    # 1. Try to find content inside deliberate JSON code blocks
    json_block_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if json_block_match:
        return json_block_match.group(1).strip()

    # 2. If no fences, try to find the first { and last } pair (brute force extraction)
    brute_match = re.search(r"(\{.*\})", text, re.DOTALL)
    if brute_match:
        return brute_match.group(1).strip()

    # 3. Fallback to manual stripping for edge cases or simple responses
    if text.startswith("```"):
        first_newline = text.find("\n")
        if first_newline != -1:
            text = text[first_newline:].strip()
        else:
            text = text[3:].strip()

    if text.endswith("```"):
        text = text[:-3].strip()

    return text.strip()


def parse_agent_response(raw_text: str) -> dict:
    """Parse a raw agent response into a structured payload dict.

    Handles markdown fence stripping, JSON extraction with media_assets
    and html_content. Returns a dict suitable for merging into a WebSocket
    response payload:
    - text: The prose/summary text for the chat bubble.
    - media_refs: List of media asset dicts (images, videos, etc.).
    - html_content: Rich HTML for content card rendering (optional).

    Args:
        raw_text: The raw text from the agent event's content parts.

    Returns:
        A dict suitable for merging into a WebSocket response payload.
    """
    from app.utils.constants import WORKSPACE_ACTION_LABELS

    result: dict = {"text": raw_text}

    try:
        json_text = strip_markdown_fences(raw_text)
        data = json.loads(json_text)

        if not isinstance(data, dict) or "data" not in data:
            # Valid JSON but not in expected envelope format — use raw text
            result["text"] = replace_gcs_urls_with_public(raw_text)
            return result

        # 1. Extract the prose text
        text_content = data["data"].get("text", str(data["data"]))
        result["text"] = replace_gcs_urls_with_public(text_content)

        # 2. Extract media references
        media_refs = data.get("media_assets", [])
        if media_refs:
            result["media_refs"] = media_refs

        # 3. Extract HTML content for rich content card rendering
        html_content = data.get("data", {}).get("html_content")
        if html_content:
            result["html_content"] = replace_gcs_urls_with_public(html_content)

        # 4. Map workspace action results to the frontend schema
        #    Backend: message, error_message, action_type, status, link
        #    Frontend: message, action, error_code, action_type, status, link
        workspace_results = data.get("workspace_results", [])
        if workspace_results:
            mapped_results = []
            for item in workspace_results:
                action_type = item.get("action_type", "action")
                status = item.get("status", "error")
                message = item.get("message")
                if not message:
                    if status == "success":
                        label = WORKSPACE_ACTION_LABELS.get(action_type, action_type)
                        message = f"{label} created"
                    else:
                        message = item.get("error_message") or f"Failed to execute {action_type}"

                mapped_results.append({
                    "action_type": action_type,
                    "action": action_type,  # alias for frontend retry logic
                    "status": status,
                    "message": message,
                    "link": item.get("link"),
                    "error_code": item.get("error_message") if status == "error" else None,
                })
            result["workspace_results"] = mapped_results

    except (json.JSONDecodeError, TypeError):
        # Not valid JSON — treat as plain prose text
        result["text"] = replace_gcs_urls_with_public(raw_text)

    return result


def extract_planned_media_blueprints(research_and_plan_text: str) -> Dict[str, Any]:
    """Extracts planned media blueprints (description_as_json, prompt, revision_notes) from RAP output.

    Args:
        research_and_plan_text: The markdown output containing embedded JSON blocks.

    Returns:
        Dict with:
          - 'by_title': Dict mapping slugified titles (e.g. 'instagram_post', 'whatsapp_invite', 'poster') to their blueprint dict.
          - 'by_category': Dict mapping content categories (e.g. 'poster', 'social_post', 'video') to their blueprint dict.
          - 'all_blueprints': List of all extracted blueprint dicts.
    """
    results: Dict[str, Any] = {
        "by_title": {},
        "by_category": {},
        "all_blueprints": [],
    }
    if not research_and_plan_text or not isinstance(research_and_plan_text, str):
        return results

    json_block_regex = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)
    for match in json_block_regex.finditer(research_and_plan_text):
        raw_json = match.group(1).strip()
        try:
            parsed = json.loads(raw_json)
            if isinstance(parsed, dict) and ("description_as_json" in parsed or "prompt" in parsed):
                category = (parsed.get("asset_type") or parsed.get("content_category") or "poster").lower()
                title = parsed.get("title") or category
                slug_title = re.sub(r"[^a-z0-9]+", "_", title.lower()).strip("_")
                
                results["by_title"][slug_title] = parsed
                results["by_category"][category] = parsed
                results["all_blueprints"].append(parsed)
        except Exception as parse_err:
            logger.debug(f"Failed to parse embedded JSON blueprint: {parse_err}")

    return results


async def fetch_reference_image_bytes(asset_record: dict) -> Optional[bytes]:
    """Fetch raw image bytes for an existing asset record from GCS or public URL.

    Args:
        asset_record: Dictionary containing 'gcs_path', 'public_url', or 'url'.

    Returns:
        Raw bytes if successfully downloaded, or None.
    """
    gcs_path = asset_record.get("gcs_path")
    if gcs_path:
        try:
            return await asyncio.to_thread(storage_svc.download_as_bytes, gcs_path)
        except Exception as gcs_err:
            logger.warning(f"Could not download reference image from GCS {gcs_path}: {gcs_err}")

    public_url = asset_record.get("public_url") or asset_record.get("url")
    if public_url and public_url.startswith("http"):
        try:
            import urllib.request
            def _download_http(url: str) -> bytes:
                req = urllib.request.Request(url, headers={"User-Agent": "EventMocha/1.0"})
                with urllib.request.urlopen(req, timeout=10) as response:
                    return response.read()
            return await asyncio.to_thread(_download_http, public_url)
        except Exception as http_err:
            logger.warning(f"Could not download reference image from HTTP {public_url}: {http_err}")
    return None


async def inject_baseline_html_for_revisions(
    callback_context: Any,
    llm_request: Any,
    include_categories: Optional[List[str]] = None,
    exclude_categories: Optional[List[str]] = None,
) -> bool:
    """Pre-model helper that injects baseline HTML for surgical copy revisions.

    Iterates over staged `revision_targets` in session state, retrieves `rich_content`
    (from state or Firestore), and appends an unambiguous 1:1 mapped baseline block
    to `llm_request.contents`.

    Args:
        callback_context: ADK callback context holding session state.
        llm_request: ADK LLM request to inject prompt into.
        include_categories: Optional list of content categories to include (e.g. ['video']).
        exclude_categories: Optional list of content categories to exclude (e.g. ['video']).

    Returns:
        True if baseline blocks were injected, False otherwise.
    """
    session_state = getattr(callback_context, "state", None) or {}
    revision_targets = session_state.get("revision_targets") or []

    if not revision_targets:
        return False

    # Apply category filtering
    filtered_targets = []
    for target in revision_targets:
        cat = (target.get("content_category") or target.get("asset_type") or target.get("type") or "").lower()
        if include_categories and cat not in [c.lower() for c in include_categories]:
            continue
        if exclude_categories and cat in [c.lower() for c in exclude_categories]:
            continue
        filtered_targets.append(target)

    if not filtered_targets:
        return False

    db = get_db_client()
    baseline_blocks: list[str] = []

    for index, target in enumerate(filtered_targets, start=1):
        target_id = target.get("asset_id") or target.get("id") or target.get("active_asset_id") or ""
        title = target.get("title") or "Content Piece"
        category = target.get("content_category") or target.get("type") or "content"
        version_num = target.get("version") or 1
        rich_content = target.get("rich_content")

        # Fallback to Firestore if rich_content not populated in state
        if not rich_content and target_id and db:
            try:
                doc_snap = await db.collection("media_assets").document(target_id).get()
                if doc_snap.exists:
                    doc_data = doc_snap.to_dict() or {}
                    rich_content = doc_data.get("rich_content")
            except Exception as fetch_err:
                logger.warning(f"Failed to fetch baseline HTML from Firestore for asset {target_id}: {fetch_err}")

        if rich_content:
            clean_html = rich_content.strip()
            baseline_blocks.append(
                f'### Target {index}: [Title: "{title}" | Category: "{category}" | Asset ID: "{target_id}" | v{version_num}]\n'
                f'```html\n{clean_html}\n```'
            )

    if baseline_blocks:
        prompt_injection = (
            "## BASELINE HTML COPY FOR TARGETED REVISIONS:\n"
            + "\n\n".join(baseline_blocks)
            + "\n\n## INSTRUCTION FOR REVISIONS:\n"
            "For each targeted asset above:\n"
            "1. Match the output `<article>` to the corresponding baseline using `data-content-type` and `data-platform`.\n"
            "2. Treat that baseline HTML as the exact ground truth.\n"
            "3. Surgically apply ONLY the requested updates from `user_critique` (e.g., updating times, headlines, or imagery).\n"
            "4. Preserve all other sentences, paragraphs, styling, and hashtags 100% verbatim."
        )

        logger.info(f"Injecting baseline HTML copy for {len(baseline_blocks)} revision target(s) into prompt.")

        if llm_request.contents is None:
            llm_request.contents = []

        llm_request.contents.append(
            types.Content(
                role="user",
                parts=[types.Part.from_text(text=prompt_injection)],
            )
        )
        return True

    return False

