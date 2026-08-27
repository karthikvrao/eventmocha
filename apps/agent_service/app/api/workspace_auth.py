"""Workspace OAuth consent flow endpoints.

Handles the Google OAuth 2.0 consent flow for Workspace permissions
using google_auth_oauthlib.flow.Flow.

The flow is:
  1. /api/auth/workspace/initiate — builds OAuth URL via Flow and redirects user
  2. /api/auth/workspace/callback — exchanges code for tokens via Flow, stores encrypted refresh token
  3. /api/user/workspace-status — returns consent status for the frontend
  4. /api/auth/workspace/revoke — revokes workspace consent
"""

import os
import json
import base64
import logging
import secrets
import traceback
from firebase_admin import auth as fb_auth
from google_auth_oauthlib.flow import Flow
from fastapi import APIRouter, HTTPException, Depends, Query
from fastapi.responses import RedirectResponse, HTMLResponse

from ..services.oauth_config import (
    WORKSPACE_SCOPES,
    get_oauth_client_id,
    get_oauth_client_secret,
    get_redirect_uri,
)
from ..services.token_service import (
    store_refresh_token,
    has_workspace_consent,
    revoke_workspace_consent,
)
from ..config import settings
from ..services.encryption_utility import encrypt_data, decrypt_data
from .auth import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(tags=["workspace-auth"])

# The frontend origin for postMessage — prevents leaking auth signals
# to arbitrary third-party windows. Defaults to settings.frontend_origin.
_FRONTEND_ORIGIN = settings.frontend_origin


def _get_oauth_client_config() -> dict:
    """Build the OAuth client config dict expected by Flow.from_client_config().
    
    This avoids needing a client_secrets.json file — credentials come from
    env vars (Secret Manager in production, .env in local dev).
    """
    return {
        "web": {
            "client_id": get_oauth_client_id(),
            "client_secret": get_oauth_client_secret(),
            "auth_uri": "https://accounts.google.com/o/oauth2/v2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [get_redirect_uri()],
        }
    }


@router.get("/api/auth/workspace/initiate")
async def initiate_workspace_auth(token: str = Query(...)):
    """Build the Google OAuth consent URL via Flow and redirect the user.

    The Firebase ID token is passed as a query param (since this is a
    browser redirect, not an API call with Authorization header).

    Args:
        token: Firebase ID token for user identification.
    """
    # Verify the Firebase token to get the user ID
    try:
        claims = fb_auth.verify_id_token(token)
        user_id = claims["uid"]
    except Exception as verify_err:
        logger.warning(f"Firebase token verification failed: {verify_err}")
        raise HTTPException(status_code=401, detail="Invalid or expired authentication token")

    # Build Flow from client config
    flow = Flow.from_client_config(
        _get_oauth_client_config(),
        scopes=WORKSPACE_SCOPES,
        redirect_uri=get_redirect_uri(),
    )

    # Manually generate code_verifier for PKCE
    # This ensures we have it available to include in the encrypted state
    code_verifier = secrets.token_urlsafe(64)
    flow.code_verifier = code_verifier

    # Encode user_id + PKCE code_verifier into OAuth state param.
    # State is Fernet-encrypted (authenticated encryption) which provides
    # tamper protection, making a separate CSRF token redundant.
    state_data = {
        "uid": user_id,
        "cv": code_verifier,
    }
    raw_state = json.dumps(state_data)
    encrypted_state = encrypt_data(raw_state)

    # Base64 encode for safe transport in URL (ensures no + or / characters)
    state = base64.urlsafe_b64encode(encrypted_state.encode()).decode()

    auth_url, _ = flow.authorization_url(
        access_type="offline",          # Required to get refresh_token
        prompt="consent",               # Always show consent screen to ensure refresh token
        include_granted_scopes="true",
        state=state,
    )

    logger.info(f"Redirecting user {user_id} to Google Workspace consent")
    return RedirectResponse(url=auth_url)


@router.get("/api/auth/workspace/callback")
async def workspace_auth_callback(
    code: str = Query(None),
    state: str = Query(None),
    error: str = Query(None),
):
    """Google redirects here after the user grants/denies consent."""
    try:
        if error:
            logger.warning(f"User denied workspace consent: {error}")
            return HTMLResponse(content=f"""
                <html><body><script>
                    window.opener.postMessage({{ type: 'WORKSPACE_ERROR', reason: 'denied' }}, '{_FRONTEND_ORIGIN}');
                    setTimeout(() => window.close(), 100);
                </script></body></html>
            """)

        if not state:
            raise HTTPException(status_code=400, detail="Missing state parameter")

        try:
            # Decode and Decrypt state
            logger.info(f"Decoding state: {state[:20]}...")
            encrypted_data = base64.urlsafe_b64decode(state.encode()).decode()
            decrypted_data = decrypt_data(encrypted_data)
            state_data = json.loads(decrypted_data)
            
            user_id = state_data.get("uid")
            code_verifier = state_data.get("cv")

            logger.info(f"Decrypted state for user: {user_id}")
            
            if not user_id or not code_verifier:
                raise ValueError("Missing uid or cv in state")
        except Exception as decrypt_err:
            logger.error(f"State decryption failed: {decrypt_err}")
            raise HTTPException(status_code=400, detail="Invalid or tampered state parameter")

        if not code:
            raise HTTPException(status_code=400, detail="No authorization code received")

        # Exchange the code for tokens using Flow
        flow = Flow.from_client_config(
            _get_oauth_client_config(),
            scopes=WORKSPACE_SCOPES,
            redirect_uri=get_redirect_uri(),
        )

        # Restore the code_verifier we extracted from the encrypted state
        flow.code_verifier = code_verifier
        
        # Use fetch_token with logic to handle potential state validation issues
        try:
            logger.info(f"Exchanging authorization code for user {user_id}")
            flow.fetch_token(code=code)
        except Exception as fetch_err:
            logger.error(f"Failed to fetch token: {fetch_err}")
            raise HTTPException(status_code=400, detail="OAuth code exchange failed.") from fetch_err

        credentials = flow.credentials
        
        # Verify that all requested scopes were granted
        # Google returns a list of strings. Some might be shorter/longer versions of the same scope.
        granted_scopes = set(credentials.scopes or [])
        required_scopes = set(WORKSPACE_SCOPES)

        # Log for debugging
        logger.info(f"Granted scopes: {granted_scopes}")
        logger.info(f"Required scopes: {required_scopes}")

        missing_scopes = required_scopes - granted_scopes
        
        if missing_scopes:
            logger.warning(f"User granted only partial consent. Missing: {missing_scopes}")
            return HTMLResponse(content=f"""
                <html><body><script>
                    window.opener.postMessage({{ type: 'WORKSPACE_ERROR', reason: 'partial_consent' }}, '{_FRONTEND_ORIGIN}');
                    setTimeout(() => window.close(), 100);
                </script></body></html>
            """)

        refresh_token = credentials.refresh_token
        if not refresh_token:
            logger.error("No refresh_token in response")
            return HTMLResponse(content=f"""
                <html><body><script>
                    window.opener.postMessage({{ type: 'WORKSPACE_ERROR', reason: 'no_refresh_token' }}, '{_FRONTEND_ORIGIN}');
                    setTimeout(() => window.close(), 100);
                </script></body></html>
            """)

        # Store the encrypted refresh token in Firestore
        await store_refresh_token(user_id, refresh_token)

        logger.info(f"Workspace consent granted and tokens stored for user {user_id}")
        return HTMLResponse(content=f"""
            <html><body><script>
                window.opener.postMessage({{ type: 'WORKSPACE_CONNECTED' }}, '{_FRONTEND_ORIGIN}');
                setTimeout(() => window.close(), 100);
            </script></body></html>
        """)
    except Exception as e:
        logger.error(f"Error in workspace_auth_callback: {e}")
        logger.error(traceback.format_exc())
        # Return a generic error page — never leak internal details to the client
        return HTMLResponse(status_code=500, content=f"""
            <html><body><script>
                window.opener.postMessage({{ type: 'WORKSPACE_ERROR', reason: 'server_error' }}, '{_FRONTEND_ORIGIN}');
                setTimeout(() => window.close(), 100);
            </script></body></html>
        """)


@router.get("/api/user/workspace-status")
async def get_workspace_status(user: dict = Depends(get_current_user)):
    """Check if the current user has connected their Google Workspace.
    
    Returns:
        JSON with hasConsent boolean.
    """
    user_id = user["uid"]
    has_consent = await has_workspace_consent(user_id)
    return {"hasConsent": has_consent}


@router.post("/api/auth/workspace/revoke")
async def revoke_workspace_access(user: dict = Depends(get_current_user)):
    """Revoke stored Google Workspace consent and clear stored refresh token."""
    user_id = user["uid"]
    await revoke_workspace_consent(user_id)
    return {"status": "revoked"}
