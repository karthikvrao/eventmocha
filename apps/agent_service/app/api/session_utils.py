import logging
from datetime import datetime, timezone as utc_timezone
from google.adk.sessions import Session

logger = logging.getLogger(__name__)


async def prepare_session_state(user_id: str, timezone: str, existing_session: Session) -> dict:
    """Prepares and returns the state delta for user metadata and local time context,
    updating the in-memory session state as a side effect if updates are needed.

    ADK re-fetches the session from remote storage on every run_async call:
    - user_id — Firebase UID
    - user_timezone — IANA timezone string from client
    - current_datetime — Formatted current date and time in user's timezone
    """
    state_delta: dict = {
        "user_id": user_id,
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

    needs_state_update = (
        existing_session.state.get("user_id") != user_id
        or existing_session.state.get("user_timezone") != timezone
        or "current_datetime" not in existing_session.state
    )

    pending_state_delta: dict = {}
    if needs_state_update:
        pending_state_delta.update(state_delta)
        logger.info(f"State update pending for session {existing_session.id}")
        existing_session.state.update(state_delta)

    return pending_state_delta
