import re
import json
import logging
from app.services.firestore_service import gs_to_public_url

logger = logging.getLogger(__name__)


def strip_markdown_fences(text: str) -> str:
    """Robustly extracts JSON from a string that may contain markdown fences.

    Tries three strategies in order:
    1. Content inside explicit ```json ... ``` code blocks.
    2. First { ... } pair found via brute-force regex.
    3. Manual fence stripping for simple ```-wrapped responses.

    Returns the extracted string (which should be valid JSON if the model
    produced well-formed output).
    
    """
    cleaned_text = text.strip()

    # 1. Try to find content inside deliberate JSON code blocks
    json_block_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned_text, re.DOTALL)
    if json_block_match:
        return json_block_match.group(1).strip()

    # 2. If no fences, try to find the first { and last } pair (brute force extraction)
    brute_match = re.search(r"(\{.*\})", cleaned_text, re.DOTALL)
    if brute_match:
        return brute_match.group(1).strip()

    # 3. Fallback to manual stripping for edge cases or simple responses
    if cleaned_text.startswith("```"):
        first_newline = cleaned_text.find("\n")
        if first_newline != -1:
            cleaned_text = cleaned_text[first_newline:].strip()
        else:
            cleaned_text = cleaned_text[3:].strip()

    if cleaned_text.endswith("```"):
        cleaned_text = cleaned_text[:-3].strip()

    return cleaned_text.strip()


def replace_gcs_urls_with_public(text: str) -> str:
    """Find gs:// URLs in text and replace with public https URL."""
    pattern = r"gs://([a-z0-9][a-z0-9._-]{1,61}[a-z0-9])/([^\s\)\"\'>\]]+)"
    
    def replace_match(match_obj):
        return gs_to_public_url(match_obj.group(0))
        
    return re.sub(pattern, replace_match, text)


def parse_agent_response(raw_text: str) -> dict:
    """Parse raw agent response text into a payload dict for text mode."""
    result: dict = {"text": raw_text}

    try:
        json_text = strip_markdown_fences(raw_text)
        data = json.loads(json_text)

        if isinstance(data, dict) and "data" in data:
            text_content = data["data"].get("text", str(data["data"]))
            result["text"] = replace_gcs_urls_with_public(text_content)
        elif isinstance(data, dict) and "text" in data:
            result["text"] = replace_gcs_urls_with_public(data["text"])
        else:
            result["text"] = replace_gcs_urls_with_public(raw_text)
    except (json.JSONDecodeError, TypeError):
        result["text"] = replace_gcs_urls_with_public(raw_text)

    return result
