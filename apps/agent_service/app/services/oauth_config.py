"""OAuth configuration for Google Workspace integration.

Centralises scopes, redirect URI logic, and OAuth client credentials
for the Workspace consent flow. Credentials come from Secret Manager
(production) or .env (local dev).
"""

import logging
from ..config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# OAuth Scopes — only what EventMocha needs
# ---------------------------------------------------------------------------
# calendar.events.owned is narrower than calendar (read/write owned events only)
WORKSPACE_SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/calendar.events.owned",
    "https://www.googleapis.com/auth/tasks",
]

# ---------------------------------------------------------------------------
# OAuth Client Credentials
# ---------------------------------------------------------------------------
def get_oauth_client_id() -> str:
    """Returns the OAuth client ID from settings."""
    return settings.google_oauth_client_id


def get_oauth_client_secret() -> str:
    """Returns the OAuth client secret from settings."""
    return settings.google_oauth_client_secret


# ---------------------------------------------------------------------------
# Redirect URI — dynamic based on env / settings
# ---------------------------------------------------------------------------
def get_redirect_uri() -> str:
    """Returns the OAuth redirect URI from settings."""
    return settings.workspace_redirect_uri
