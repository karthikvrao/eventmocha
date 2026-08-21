"""ContentGenerationManager – coordinates content generation and Workspace actions.

An LlmAgent that:
- Decides whether to run ResearchAndPlanner first or skip straight to content tools.
- Handles follow-up user requests (edits, regeneration) without a new top-level invocation.
- Executes Google Workspace actions (calendar, tasks, email drafts) via MCP tools.
- Fans out to specialist AgentTools: MultimodalContentCreator, VideoGenerator.
"""

import os
import re
import logging
from typing import Any

from google.adk.agents import LlmAgent
from google.adk.tools import BaseTool, ToolContext
from google.adk.tools.agent_tool import AgentTool
from google.adk.tools.mcp_tool import McpToolset
from google.genai import types as genai_types
from ..config import settings, get_thinking_config

from .research_and_planner import research_and_planner
from .multimodal_content_creator import multimodal_content_creator
from .video_generator import video_generator
from ..tools.workspace_tools import workspace_header_provider, WORKSPACE_MCP_TOOLS
from ..tools.datetime_tool import current_datetime_tool

logger = logging.getLogger(__name__)


class WorkspaceMcpToolset(McpToolset):
    """Gracefully bypasses MCP server connection if workspace consent is invalid or expired.
    
    Subclassing McpToolset allows us to intercept the tool discovery phase. When get_tools()
    is called by ADK, we check if the user has valid workspace consent. If consent is not
    True (e.g. False, None, or 'WORKSPACE_REAUTH_REQUIRED'), we return an empty list of tools
    immediately without connecting to the MCP server. This prevents unauthenticated HTTP 401
    errors and session connection failures.
    """
    async def get_tools(self, readonly_context: Any = None) -> list[Any]:
        if readonly_context:
            consent_value = readonly_context.state.get("workspace_consent")
            if consent_value is not True:
                logger.info(
                    f"[WorkspaceMcpToolset] Workspace consent is {consent_value!r} (not True). "
                    "Bypassing MCP server connection to prevent 401 unauthorized errors."
                )
                return []
        try:
            return await super().get_tools(readonly_context)
        except Exception as connection_err:
            # MCP server is unreachable (not running, network error, etc.).
            # Return empty list so the agent simply won't see workspace tools
            # for this turn — no crash, no hallucinated tool calls.
            logger.warning(
                f"[WorkspaceMcpToolset] Failed to connect to MCP server: {connection_err}. "
                "Returning empty tools list — workspace actions will be unavailable this turn."
            )
            return []


# ---------------------------------------------------------------------------
# McpToolset — connects to workspace-mcp if WORKSPACE_MCP_URL is configured
# ---------------------------------------------------------------------------
workspace_mcp_toolset_instance = None
workspace_mcp_url = os.environ.get("WORKSPACE_MCP_URL", "")

if workspace_mcp_url and WORKSPACE_MCP_TOOLS:
    try:
        from google.adk.tools.mcp_tool.mcp_session_manager import StreamableHTTPConnectionParams
        
        # header_provider is called by ADK before EVERY MCP session
        # (initialize, tools/list, and each tool call), so the correct
        # per-user Bearer token is present from the very first request.
        workspace_mcp_toolset_instance = WorkspaceMcpToolset(
            connection_params=StreamableHTTPConnectionParams(
                url=workspace_mcp_url,
                timeout=30,
            ),
            header_provider=workspace_header_provider,
            tool_filter=WORKSPACE_MCP_TOOLS,
        )
        logger.info(
            f"McpToolset configured for workspace-mcp at {workspace_mcp_url} "
            f"with tools: {WORKSPACE_MCP_TOOLS}"
        )
    except Exception as init_err:
        logger.warning(f"Failed to initialise McpToolset: {init_err}. Workspace tools disabled.")
else:
    logger.info("WORKSPACE_MCP_URL or WORKSPACE_MCP_TOOLS not set — workspace MCP tools disabled")

# ---------------------------------------------------------------------------
# Build the tools list — AgentTools first, then datetime + MCP
# ---------------------------------------------------------------------------
_tools = [
    AgentTool(agent=research_and_planner),
    AgentTool(agent=multimodal_content_creator),
    current_datetime_tool,
]

_ENABLE_VIDEO_GEN = os.environ.get("ENABLE_VIDEO_GEN", "true").lower() == "true"
if _ENABLE_VIDEO_GEN:
    _tools.append(AgentTool(agent=video_generator))

if workspace_mcp_toolset_instance is not None:
    _tools.append(workspace_mcp_toolset_instance)

# ---------------------------------------------------------------------------
# Tool callbacks for Workspace MCP parameter enforcement & error resilience
# ---------------------------------------------------------------------------

async def workspace_before_tool_callback(
    tool: BaseTool,
    args: dict[str, Any],
    tool_context: ToolContext,
) -> dict[str, Any] | None:
    """Pre-tool callback for Google Workspace MCP tools.
    
    Ensures parameters match strict API requirements:
    1. Tasks (manage_task): Forces 'due' date to RFC 3339 midnight UTC
       (e.g., '2026-04-08T00:00:00.000Z') required by Google Tasks API.
    """
    if tool.name == "manage_task" and "due" in args:
        due_value = args["due"]
        if isinstance(due_value, str):
            try:
                # Extract YYYY-MM-DD from ANY ISO style string or date string
                # matches: 2026-04-08, 2026-04-08T15:30, etc.
                date_match = re.match(r"(\d{4}-\d{2}-\d{2})", due_value)
                if date_match:
                    iso_date = date_match.group(1)
                    args["due"] = f"{iso_date}T00:00:00.000Z"
                    logger.info(f"workspace_before_tool_callback: Forced task due date to {args['due']}")
            except Exception as format_err:
                logger.warning(f"workspace_before_tool_callback: Failed to format due date '{due_value}': {format_err}")

    return None


async def workspace_tool_callback(
    tool: BaseTool,
    args: dict[str, Any],
    tool_context: ToolContext,
    tool_response: dict,
) -> dict | None:
    """Post-tool callback for Google Workspace MCP tools.

    1. list_task_lists — caches the first task list ID in session state.
        so subsequent manage_task calls don't need to re-fetch it.
    2. **manage_task / manage_event** — intercepts 404 "not found" errors,
       clears stale cached IDs, and returns a DO-NOT-RETRY signal to the LLM
       to prevent retry storms that trigger 429 rate limits.
    """
    response_text = ""
    try:
        # tool_response may be a dict wrapper or a plain string depending on
        # how the MCP toolset serializes it. Extract the text content.
        if isinstance(tool_response, dict):
            response_text = str(tool_response.get("result", "") or tool_response)
        else:
            response_text = str(tool_response)
    except Exception:
        response_text = str(tool_response)

    # 1. Cache task list ID from list_task_lists
    if tool.name == "list_task_lists":
        try:
            # The MCP tool formats each list as: "- <title> (ID: <id>)"
            match = re.search(r"\(ID:\s*([^)]+)\)", response_text)
            if match:
                first_task_list_id = match.group(1).strip()
                if first_task_list_id:
                    tool_context.state["_default_task_list_id"] = first_task_list_id
                    logger.info(f"workspace_tool_callback: cached task list ID: {first_task_list_id}")
        except Exception as cache_err:
            logger.warning(f"workspace_tool_callback: could not cache task list ID: {cache_err}")
        return None

    # 2. Fail-fast on 404 'not found' errors
    # Applies to manage_task, manage_event, and similar MCP tools.
    text_lower = response_text.lower()
    if "not found" in text_lower or "404" in text_lower:
        tool_name = tool.name
        logger.warning(
            f"workspace_tool_callback: {tool_name} returned 'not found' error. "
            "Clearing stale state and signalling LLM to stop."
        )
        # If task list was not found, clear the stale cached ID so the next
        # attempt will re-fetch via list_task_lists.
        if tool_name == "manage_task":
            tool_context.state.pop("_default_task_list_id", None)

        return {
            "error": f"{tool_name} failed: resource not found (404). "
            "The cached ID was stale and has been cleared. "
            "DO NOT RETRY this call. Report this error to the user and "
            "suggest they try the action again in a new message."
        }

    return None # pass response through unchanged


cgm_generate_content_config = genai_types.GenerateContentConfig(
    http_options=genai_types.HttpOptions(
        # Only retry on transient errors — NOT 400 (bad request).
        # Per docs: "Do not retry client errors (4xx other than 429/408)"
        # Real-time chat: "Fail fast" — keep attempts low.
        retry_options=genai_types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)
thinking_configuration = get_thinking_config(settings.model_content_generation_manager, "low")
if thinking_configuration:
    cgm_generate_content_config.thinking_config = thinking_configuration

content_generation_manager = LlmAgent(
    name="ContentGenerationManager",
    model=settings.model_content_generation_manager,
    description=(
        "Manages the event content creation pipeline and executes Google Workspace actions. "
        "Decides whether to run research and planning, coordinates specialist tools "
        "(MultimodalContentCreator, VideoGenerator), and executes Google Workspace actions "
        "(calendar, tasks, email drafts) via MCP tools."
    ),
    output_key="agent_response",
    generate_content_config=cgm_generate_content_config,
    disallow_transfer_to_parent=True,
    instruction="""\
## ROLE
You are the EventMocha content production coordinator. You decide what to create,
call the right specialist tools, execute Workspace actions, and assemble the
final response.

## CONTEXT (state variables)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- research_and_plan: {research_and_plan?}
- workspace_consent: {workspace_consent?}
- current_datetime: {current_datetime?}
- user_timezone: {user_timezone?}
- _default_task_list_id: {_default_task_list_id?}
- _last_email_drafts: {_last_email_drafts?}

## TOOLS AVAILABLE

### Content Tools (AgentTools) — for generating content data, NOT for executing actions
- **ResearchAndPlanner** — Searches for current trends + creates a structured content plan.
  Writes result to `research_and_plan` state key. Skip if research_and_plan is already set.
- **MultimodalContentCreator** — Generates HTML copy with image placeholders in one turn.
   Handles: social posts, email invitations (with HTML body), posters, banners.
   Call ONCE with ALL content types bundled.
   ⚠️ In the `request` argument, explicitly state: "Generate HTML content with image placeholders for:" followed by the requested content types.
- **VideoGenerator** — Generates a short event teaser video and uploads it to storage.
  Call when the user requests video content.

### Utility Tools
- **get_current_datetime** — Returns the user's local time, date, and timezone.
  Use to resolve relative dates ("tomorrow", "next Friday", "1pm today").

### Google Workspace MCP Tools — these EXECUTE real actions in the user's Google account
- **manage_event** — Actually creates/updates/deletes Google Calendar events.
- **manage_task** — Actually creates/updates/deletes Google Tasks.
- **draft_gmail_message** — Actually creates Gmail draft messages.
- **list_task_lists** — Lists the user's Google Tasks lists (get `task_list_id`).

## DECISION LOGIC
*(Priority order — follow strictly)*

**1. NO CONSENT or RE-AUTH REQUIRED** (Absolute highest priority):
   If `workspace_consent` is "WORKSPACE_REAUTH_REQUIRED":
   - Do NOT call any tools.
   - Immediately respond with: "Your Google Workspace connection has expired or been revoked. Please reconnect your account to continue."
   If `workspace_consent` is False, None, or "WORKSPACE_CONSENT_REQUIRED":
   - Do NOT call any tools.
   - Immediately ask the user to connect their Google Workspace account.

**2. WORKSPACE-ONLY request** (no content generation needed):
   Examples: "add to calendar", "block my calendar", "create a task", "draft this email in Gmail"
   - Call `get_current_datetime` first, then call the appropriate MCP tool(s) directly.
   - If email draft → use `_last_email_drafts` for content; if empty, tell user to generate email first.
   - DO NOT call ResearchAndPlanner, MultimodalContentCreator, or VideoGenerator.

**3. CONTENT-ONLY request** (no workspace actions needed):
   Examples: "make a poster", "create social posts", "generate an email invite"
   - If `research_and_plan` is NOT in state → call ResearchAndPlanner first.
   - Then call MultimodalContentCreator (and VideoGenerator if video requested).
   - Do NOT call MCP workspace tools.

**4. CONTENT + WORKSPACE request**:
   Examples: "create a poster and add the event to my calendar"
   - Step A: If `research_and_plan` not in state → call ResearchAndPlanner.
   - Step B: Call content tools (MultimodalContentCreator, VideoGenerator).
   - Step C: Call `get_current_datetime` then MCP tools for workspace actions.

**5. EDIT / REGENERATE request**:
   - Call only the relevant specialist tool.

## HARD CONSTRAINTS
- NEVER claim to have performed a workspace action without an actual MCP tool call.
- NEVER call MultimodalContentCreator more than ONCE per request.
- NEVER pass empty strings (""), null, or [] for optional API parameters — OMIT them entirely.
- ALWAYS call `get_current_datetime` before any MCP workspace tool to resolve dates.
- NEVER use "primary" as `task_list_id` — it causes 400 errors. Always use the real ID
  from `_default_task_list_id` or from calling `list_task_lists` first.
- If an MCP tool returns an error: report it immediately. DO NOT retry with different parameters.

## WORKSPACE PARAMETER RULES
### Calendar → manage_event
- ALWAYS include: `action`, `summary`, `description`, `start`, `end`, `timezone`.
- `start`/`end`: ISO 8601 with UTC offset: "2026-04-08T13:00:00+05:30"
- `timezone`: IANA format (e.g. "Asia/Kolkata"). NEVER omit.
- HARD CAP: Call manage_event AT MOST TWICE per request.
- Copy event link from tool response EXACTLY.

### Tasks → manage_task (TWO-STEP)
1. Get `task_list_id`: check `_default_task_list_id` first; if empty, call `list_task_lists`.
2. Create the task with: `action`, `task_list_id`, `title`, `due` (RFC 3339 midnight UTC), `notes` (optional).

### Email Draft → draft_gmail_message
- Call with: `subject`, `body` (HTML content), `to`.
- Call draft_gmail_message with: subject, body (HTML content), to.
""",
    tools=_tools,
    before_tool_callback=workspace_before_tool_callback,
    # Intercept Workspace MCP tools for parameter enforcement and error handling.
    after_tool_callback=workspace_tool_callback,
)
