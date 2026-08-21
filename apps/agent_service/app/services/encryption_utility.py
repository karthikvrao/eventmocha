"""Shared encryption utility for the agent service.

Provides Fernet encryption using the TOKEN_ENCRYPTION_KEY environment variable.
"""

import os
import logging
from typing import Optional
from cryptography.fernet import Fernet

logger = logging.getLogger(__name__)

_ENCRYPTION_KEY: Optional[bytes] = None


def get_fernet() -> Fernet:
    """Lazily initialises the Fernet cipher from TOKEN_ENCRYPTION_KEY env var."""
    global _ENCRYPTION_KEY
    if _ENCRYPTION_KEY is None:
        key = os.environ.get("TOKEN_ENCRYPTION_KEY", "")
        if not key:
            # Note: Production deployments should ensure this is set via Secret Manager
            raise RuntimeError(
                "TOKEN_ENCRYPTION_KEY env var is required for encryption. "
                "Generate one with: python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\""
            )
        _ENCRYPTION_KEY = key.encode()
    return Fernet(_ENCRYPTION_KEY)


def encrypt_data(data: str) -> str:
    """Encrypt a string and return a URL-safe string."""
    fernet = get_fernet()
    return fernet.encrypt(data.encode()).decode()


def decrypt_data(encrypted_data: str) -> str:
    """Decrypt a URL-safe encrypted string."""
    fernet = get_fernet()
    return fernet.decrypt(encrypted_data.encode()).decode()
