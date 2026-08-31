"""ResponseFormatter — schema-enforced final response formatter.

This is a terminal agent in the ContentPipeline SequentialAgent.
Its ONLY job is to read the assembled agent_response written by
ContentGenerationManager and format it into a valid FinalResponse JSON object.

Design constraints:
  - No tools: output_schema + tools is unreliable; this agent is schema-only.
  - include_contents="none": reads only session state, ignores conversation history.
  - disallow_transfer_to_parent=True + disallow_transfer_to_peers=True: prevents
    delegation/transfer instead of outputting — this agent must ALWAYS produce output.
"""

from google.adk.agents import LlmAgent
from google.genai import types as genai_types

from .models import FinalResponse
from ..config import settings, get_thinking_config

formatter_generate_content_config = genai_types.GenerateContentConfig(
    response_mime_type="application/json",
    http_options=genai_types.HttpOptions(
        retry_options=genai_types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)

formatter_generate_content_config.thinking_config = get_thinking_config(
    settings.model_response_formatter, 
    genai_types.ThinkingLevel.LOW
)

response_formatter = LlmAgent(
    name="ResponseFormatter",
    model=settings.model_response_formatter,
    description=(
        "Formats the assembled agent_response from ContentGenerationManager "
        "into a structured FinalResponse JSON object. Terminal schema-only node."
    ),
    # Read only from session state — no conversation history needed.
    include_contents="none",
    # Prevent delegation: this agent MUST output, never transfer.
    disallow_transfer_to_parent=True,
    disallow_transfer_to_peers=True,
    # Enforce structured output — NO tools here, so output_schema works reliably.
    output_schema=FinalResponse,
    output_key="structured_agent_response",
    generate_content_config=formatter_generate_content_config,
    instruction="""\
## ROLE
You are a JSON formatter. Your sole responsibility is to convert the assembled
agent response into a valid, structured FinalResponse JSON object.

## CONTEXT (state variables)
- agent_response: {agent_response?}

## DECISION LOGIC
1. Parse agent_response from the context above.
2. Map its content into the FinalResponse schema fields:
   - `data.text` — the primary markdown message for the user.
   - `data.html_content` — any HTML content if present.
   - `data.productivity_actions` — calendar_events, tasks, email_drafts if present.
   - `media_assets` — preserve all generated media items (asset_id, url, thumbnail_url, asset_type, content_category, html_content, version, root_asset_id, parent_asset_id, revision_notes). NEVER drop thumbnail_url, version, or media_assets.
   - `workspace_results` — preserve all workspace MCP action results (action_type, status, message, link). NEVER drop workspace_results.
3. If agent_response is a valid JSON string matching FinalResponse, pass it through directly.
4. If agent_response is plain text, wrap it into `data.text`; set other fields to defaults.

## HARD CONSTRAINTS
- Output ONLY the FinalResponse JSON. No explanation, no preamble, no markdown fences.
- NEVER delegate or transfer to any other agent.
- If agent_response is missing or empty, output a minimal valid FinalResponse:
  `{"data": {"text": "I was unable to generate a response. Please try again."}, "media_assets": [], "workspace_results": []}`
""",
)
