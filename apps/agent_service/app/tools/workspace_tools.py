"""Workspace tools — McpToolset header_provider for per-session auth.

`workspace_header_provider` is a synchronous callable passed to McpToolset's
`header_provider` parameter. ADK calls it with a ReadonlyContext before every
MCP session (including `initialize`, `tools/list`, and individual tool calls),
providing clean per-request auth without any shared mutable state.

Token flow:
  1. `chat.py` (before `runner.run_async`) mints a fresh access token and
     persists it to session state as `_workspace_access_token`.
  2. ADK re-fetches the remote session before each run, so the token is
     present in `context.state` when `workspace_header_provider` is called.
  3. The provider returns `{"Authorization": "Bearer <token>"}` — no global
     state, no lock, no race condition between concurrent user sessions.

The tool names are read from the WORKSPACE_MCP_TOOLS env var so that
adding/removing tools requires no code changes.
"""

import os
import logging
from typing import Dict

from google.adk.agents.readonly_context import ReadonlyContext

from ..config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# MCP tool names — driven by Settings, shared with McpToolset's tool_filter
# ---------------------------------------------------------------------------
# Filter out empty strings to handle trailing commas or empty settings
WORKSPACE_MCP_TOOLS: list[str] = [
    tool_name.strip() for tool_name in settings.workspace_mcp_tools.split(",")
    if tool_name.strip()
]


def workspace_header_provider(context: ReadonlyContext) -> Dict[str, str]:
    """Return per-session Authorization headers for the workspace-mcp server.

    Called by McpToolset before EVERY MCP session — including the initial
    `initialize` + `tools/list` requests. The token must already be cached
    in `_workspace_access_token` by `chat.py` before `runner.run_async`.

    With `EXTERNAL_OAUTH21_PROVIDER=true` on the workspace-mcp server, ALL
    requests require a valid `Authorization: Bearer <google-access-token>`.
    This provider ensures the correct token is present from the very first
    request onwards, safe across concurrent user sessions (no shared state).

    Args:
        context: ReadonlyContext provided by ADK, giving access to per-session
        state(user_id, _workspace_access_token, etc.).

    Returns:
        Dict with Authorization header, or empty dict if consent/token missing.
    """
    session_state = context.state

    consent_value = session_state.get("workspace_consent")
    # If user hasn't granted consent or needs re-auth, send no auth
    if consent_value is not True:
        logger.debug(
            f"[workspace_header_provider] Workspace consent is {consent_value!r} (not True) — "
            "omitting Authorization header"
        )
        return {}
    
    # The token was pre-fetched in chat.py before run_async and persisted
    # to session state so it's available here synchronously.
    access_token = session_state.get("_workspace_access_token")
    if not access_token:
        logger.warning(
            "[workspace_header_provider] workspace_consent is True but "
            "_workspace_access_token is missing from session state."
            "Token may not have been pre-fetched"
        )
        return {}

    logger.debug(
        f"[workspace_header_provider] Injecting token for user_id={session_state.get('user_id', 'unknown')}"
    )
    return {"Authorization": f"Bearer {access_token}"}
