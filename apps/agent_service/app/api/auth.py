from typing import Any, Dict
from fastapi import Header, HTTPException, status


async def get_current_user(
    authorization: str = Header(None)
) -> Dict[str, Any]:
    """
    Extract authenticated user information from Authorization header.
    Provides graceful fallback for local development when token is not present.
    """
    if authorization and authorization.startswith("Bearer "):
        token_value = authorization.split("Bearer ")[1].strip()
        # In later commits, this verifies the Firebase ID token using firebase_admin.auth
        return {
            "uid": "dev-user",
            "email": "dev@eventmocha.local",
            "token": token_value
        }

    # Development fallback user
    return {
        "uid": "dev-user",
        "email": "dev@eventmocha.local",
        "displayName": "Developer"
    }
