"""Token service — encrypt/store/refresh OAuth tokens for Workspace.

Refresh tokens are Fernet-encrypted before storage in Firestore.
Access tokens are minted on-demand from refresh tokens and cached
in ADK session state with per-session injection.
"""

import asyncio
import logging
from google.auth.transport.requests import Request as AuthRequest
from google.oauth2.credentials import Credentials

from .oauth_config import (
    WORKSPACE_SCOPES,
    get_oauth_client_id,
    get_oauth_client_secret,
)
from .firestore_service import get_db_client
from .encryption_utility import get_fernet

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Firestore collection for encrypted tokens
# ---------------------------------------------------------------------------
WORKSPACE_TOKENS_COLLECTION = "user_workspace_tokens"


async def store_refresh_token(user_id: str, refresh_token: str) -> None:
    """Encrypt and store the user's Workspace refresh token in Firestore.

    Args:
        user_id: Firebase UID of the user.
        refresh_token: The raw refresh token from Google OAuth callback.
    """
    fernet = get_fernet()
    encrypted_token = fernet.encrypt(refresh_token.encode()).decode()

    firestore_db = get_db_client()
    document_reference = firestore_db.collection(WORKSPACE_TOKENS_COLLECTION).document(user_id)
    await document_reference.set({
        "encrypted_refresh_token": encrypted_token,
        "has_consent": True,
    }, merge=True)

    logger.info(f"Stored encrypted refresh token for user {user_id}")


async def has_workspace_consent(user_id: str) -> bool:
    """Check if the user has granted Workspace consent.

    Args:
        user_id: Firebase UID of the user.

    Returns:
        True if the user has a stored refresh token with consent flag.
    """
    firestore_db = get_db_client()
    document_reference = firestore_db.collection(WORKSPACE_TOKENS_COLLECTION).document(user_id)
    document_snapshot = await document_reference.get()

    if not document_snapshot.exists:
        return False

    return document_snapshot.to_dict().get("has_consent", False)


class TokenResult:
    """Holds a minted access token and its UTC expiry time."""
    __slots__ = ("token", "expiry_iso")

    def __init__(self, token: str, expiry_iso: str | None):
        self.token = token
        self.expiry_iso = expiry_iso


async def get_user_access_token(user_id: str) -> TokenResult:
    """Mint a fresh access token from the user's stored refresh token.

    Uses google-auth to handle token refresh automatically.

    Args:
        user_id: Firebase UID of the user.

    Returns:
        TokenResult with the access token and its ISO 8601 UTC expiry.

    Raises:
        ValueError: If no refresh token is stored for this user.
        google.auth.exceptions.RefreshError: If the token was revoked.
    """
    firestore_db = get_db_client()
    document_reference = firestore_db.collection(WORKSPACE_TOKENS_COLLECTION).document(user_id)
    document_snapshot = await document_reference.get()

    if not document_snapshot.exists:
        raise ValueError(f"No workspace tokens found for user {user_id}")

    data = document_snapshot.to_dict()
    encrypted_token = data.get("encrypted_refresh_token", "")
    if not encrypted_token:
        raise ValueError(f"No encrypted refresh token for user {user_id}")

    # Decrypt the refresh token
    fernet = get_fernet()
    refresh_token = fernet.decrypt(encrypted_token.encode()).decode()

    # Build credentials and force a refresh to get a fresh access token
    credentials = Credentials(
        token=None,  # No cached access token — force refresh
        refresh_token=refresh_token,
        client_id=get_oauth_client_id(),
        client_secret=get_oauth_client_secret(),
        token_uri="https://oauth2.googleapis.com/token",
        scopes=WORKSPACE_SCOPES,
    )

    # Offload synchronous HTTP refresh to thread to avoid blocking asyncio event loop during the ~200-500ms token refresh.
    await asyncio.to_thread(credentials.refresh, AuthRequest())

    expiry_iso = credentials.expiry.isoformat() + "Z" if credentials.expiry else None

    logger.info(
        f"Minted fresh access token for user {user_id} "
        f"(expires: {expiry_iso})"
    )
    return TokenResult(token=credentials.token, expiry_iso=expiry_iso)


async def revoke_workspace_consent(user_id: str) -> None:
    """Mark the user's Workspace consent as revoked in Firestore.

    Called when a RefreshError indicates the user revoked access
    in their Google Account settings. Does NOT call Google's revocation
    API.
    Args:
        user_id: Firebase UID of the user.
    """
    firestore_db = get_db_client()
    document_reference = firestore_db.collection(WORKSPACE_TOKENS_COLLECTION).document(user_id)
    await document_reference.set({
        "has_consent": False,
        "encrypted_refresh_token": "",  # Clear the stale token
    }, merge=True)

    logger.info(f"Revoked workspace consent for user {user_id}")
