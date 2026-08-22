"""OAuth configuration for Google Workspace integration.

Centralises scopes, redirect URI logic, and OAuth client credentials
for the Workspace consent flow. Credentials come from Secret Manager
(production) or .env (local dev).
"""

import os
import logging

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
# In production these come from Secret Manager (mounted as env vars by Cloud Run).
# In local dev they come from .env.
def get_oauth_client_id() -> str:
    """Returns the OAuth client ID from environment."""
    return os.environ.get("GOOGLE_OAUTH_CLIENT_ID", "")


def get_oauth_client_secret() -> str:
    """Returns the OAuth client secret from environment."""
    return os.environ.get("GOOGLE_OAUTH_CLIENT_SECRET", "")


# ---------------------------------------------------------------------------
# Redirect URI — dynamic based on env
# ---------------------------------------------------------------------------
def get_redirect_uri() -> str:
    """Returns the OAuth redirect URI.

    Local dev:   http://localhost:8000/api/auth/workspace/callback
    Production:  https://<cloud-run-url>/api/auth/workspace/callback
    """
    return os.environ.get(
        "WORKSPACE_REDIRECT_URI",
        "http://localhost:8000/api/auth/workspace/callback",
    )
