"""Datetime tool for ADK agents – provides current date and time info.

Returns both UTC and the user's local timezone (if known from session state)
so agents can correctly resolve relative dates like "tomorrow at 1pm".
"""
from datetime import datetime
import pytz
from google.adk.tools import FunctionTool, ToolContext


def get_current_datetime(tool_context: ToolContext) -> dict:
    """Returns the current date, time, and timezone information.

    Use this when you need to resolve relative dates (like 'next Friday or three days from now')
    or need to know the current date for scheduling.

    Returns:
        A dict with current time in UTC and the user's local timezone (if known).
    """
    now_utc = datetime.now(pytz.UTC)
    result = {
        "utc_iso": now_utc.isoformat(),
        "utc_formatted": now_utc.strftime("%A, %B %d, %Y at %I:%M %p UTC"),
    }

    # If the user's timezone is in session state (injected from the browser's Intl.DateTimeFormat),
    # show the local time too. This is critical for correct scheduling.
    user_tz_name = tool_context.state.get("user_timezone")
    if user_tz_name:
        try:
            user_tz = pytz.timezone(user_tz_name)
            now_local = now_utc.astimezone(user_tz)
            result["user_timezone"] = user_tz_name
            result["local_iso"] = now_local.isoformat()
            result["local_formatted"] = now_local.strftime(
                "%A, %B %d, %Y at %I:%M %p %Z"
            )
            result["utc_offset"] = now_local.strftime("%z")  # e.g. "+0530"
            result["note"] = (
                f"The user is in {user_tz_name}. ALWAYS use this timezone "
                f"when the user says times like '1pm' or 'tomorrow morning'. "
                f"Pass timezone='{user_tz_name}' to manage_event."
            )
        except pytz.exceptions.UnknownTimeZoneError:
            result["note"] = (
                f"Unknown timezone '{user_tz_name}'. "
                "Use UTC and ask the user to confirm."
            )
    else:
        result["note"] = (
            "User timezone is unknown. Ask the user what timezone they are in, "
            "or use UTC and note it in the response."
        )

    return result


current_datetime_tool = FunctionTool(get_current_datetime)
