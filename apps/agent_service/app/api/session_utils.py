import logging
from datetime import datetime, timezone as utc_timezone, timedelta
from typing import Optional
from google.adk.sessions import Session
from ..config import settings
from ..services.token_service import has_workspace_consent, get_user_access_token, TokenResult

logger = logging.getLogger(__name__)


async def prepare_session_state(user_id: str, timezone: str, existing_session: Session) -> dict:
    """Prepares and returns the state delta for workspace token and user metadata,
    updating the in-memory session state as a side effect if updates are needed.

    ADK re-fetches the session from remote storage on every run_async call:
    - user_id — Firebase UID, read by workspace_header_provider
    - workspace_consent — bool / string, gating header injection
    - _workspace_access_token — fresh Google access token (~1 hr TTL),
      read synchronously by workspace_header_provider before EVERY MCP session.

    Minting here (once per WS connection) avoids async work inside the
    synchronous header_provider callback, and keeps auth logic out of the
    agent/tool layer entirely.
    """
    try:
        consent = await has_workspace_consent(user_id)
    except Exception as consent_err:
        logger.warning(f"Could not check workspace consent for user {user_id}: {consent_err}")
        consent = False

    # Mint a fresh access token upfront (only if the user has consented).
    token_result: Optional[TokenResult] = None
    workspace_reauth = False
    if consent:
        try:
            token_result = await get_user_access_token(user_id)
            logger.info(f"Minted workspace access token for user {user_id}")
        except Exception as token_err:
            # Refresh token likely revoked or expired. Mark for reauth so
            # the agent tells the user to reconnect instead of hallucinating.
            logger.warning(
                f"Could not mint workspace access token for user {user_id}: {token_err}. "
                "Marking WORKSPACE_REAUTH_REQUIRED."
            )
            workspace_reauth = True

    # Persist values to remote session
    state_delta: dict = {
        "user_id": user_id,
        # Signal reauth needed when token refresh fails — the CGM instruction
        # checks for this string and tells the user to reconnect.
        "workspace_consent": "WORKSPACE_REAUTH_REQUIRED" if workspace_reauth else consent,
    }

    if timezone:
        state_delta["user_timezone"] = timezone

    # Pre-compute current_datetime as a human-readable string so all agents
    # can read the current time via {current_datetime?} template substitution.
    try:
        import zoneinfo
        tz_obj = zoneinfo.ZoneInfo(timezone) if timezone else utc_timezone.utc
        now_dt = datetime.now(tz_obj)
    except Exception:
        now_dt = datetime.now(utc_timezone.utc)
    state_delta["current_datetime"] = now_dt.strftime("%A, %B %d %Y %I:%M %p %Z")
    # e.g. "Tuesday, April 08 2026 04:26 PM IST"
    if token_result:
        # Using underscore prefix as a convention for "internal/transient" keys.
        state_delta["_workspace_access_token"] = token_result.token
        state_delta["_workspace_token_expiry"] = token_result.expiry_iso
    elif workspace_reauth:
        # Clear any stale token left from a previous connection so the
        # header_provider doesn't send an expired token to the MCP server.
        state_delta["_workspace_access_token"] = ""
        state_delta["_workspace_token_expiry"] = ""

    # Always track when reauth is needed (to clear stale token) or when
    # any tracked field has changed.
    new_consent = state_delta["workspace_consent"]
    new_token = state_delta.get("_workspace_access_token")
    needs_state_update = (
        workspace_reauth
        or existing_session.state.get("user_id") != user_id
        or existing_session.state.get("workspace_consent") != new_consent
        or (new_token and existing_session.state.get("_workspace_access_token") != new_token)
        or existing_session.state.get("user_timezone") != timezone
        or "current_datetime" not in existing_session.state
    )

    pending_state_delta: dict = {}
    if needs_state_update:
        pending_state_delta.update(state_delta)
        logger.info(
            f"Workspace state update pending for session {existing_session.id} "
            f"(consent={new_consent}, token={'minted' if token_result else 'cleared' if workspace_reauth else 'skipped'})"
        )
        existing_session.state.update(state_delta)

    return pending_state_delta


async def maybe_refresh_workspace_token(session: Session, user_id: str) -> dict:
    """Check if the workspace token in session state is expiring soon and return state delta to refresh it."""
    if not session.state.get("workspace_consent"):
        return {}

    expiry_iso = session.state.get("_workspace_token_expiry")
    if not expiry_iso:
        # No expiry known (e.g. legacy state) or missing. Force refresh.
        needs_refresh = True
    else:
        try:
            # Parse the ISO 8601 string (e.g., '2026-05-13T15:13:21.123456Z')
            # Removing 'Z' and parsing as UTC
            expiry_dt = datetime.fromisoformat(expiry_iso.replace('Z', '+00:00'))
            now_dt = datetime.now(utc_timezone.utc)
            # Refresh if expiring within 10 minutes
            needs_refresh = (expiry_dt - now_dt) < timedelta(minutes=10) or expiry_dt <= now_dt
        except Exception as parse_err:
            logger.warning(f"Failed to parse token expiry '{expiry_iso}': {parse_err}. Forcing refresh.")
            needs_refresh = True

    if needs_refresh:
        logger.info(f"Workspace token for user {user_id} is expiring soon (or missing). Refreshing...")
        try:
            token_result = await get_user_access_token(user_id)
            state_delta = {
                "_workspace_access_token": token_result.token,
                "_workspace_token_expiry": token_result.expiry_iso,
                "workspace_consent": True,  # Ensure we clear any REAUTH flag
            }
            # Update local memory immediately
            session.state.update(state_delta)
            logger.info(f"Refreshed workspace token for user {user_id} successfully.")
            return state_delta
        except Exception as refresh_err:
            logger.warning(f"Could not refresh workspace token for user {user_id}: {refresh_err}")
            state_delta = {
                "workspace_consent": "WORKSPACE_REAUTH_REQUIRED",
                "_workspace_access_token": "",
                "_workspace_token_expiry": "",
            }
            session.state.update(state_delta)
            return state_delta

    return {}
