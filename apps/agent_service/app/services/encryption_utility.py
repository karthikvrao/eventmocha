"""Shared encryption utility for the agent service.

Provides Fernet encryption using the TOKEN_ENCRYPTION_KEY environment variable.
"""

import logging
from typing import Optional
from cryptography.fernet import Fernet

from ..config import settings

logger = logging.getLogger(__name__)

_ENCRYPTION_KEY: Optional[bytes] = None


def get_fernet() -> Fernet:
    """Lazily initialises the Fernet cipher from settings.token_encryption_key."""
    global _ENCRYPTION_KEY
    if _ENCRYPTION_KEY is None:
        key = settings.token_encryption_key
        if not key:
            # Note: Production deployments should ensure this is set via Secret Manager or environment
            raise RuntimeError(
                "TOKEN_ENCRYPTION_KEY is required for encryption. "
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
