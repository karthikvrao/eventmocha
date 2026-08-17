from fastapi import APIRouter
from datetime import datetime, timezone

router = APIRouter(tags=["health"])


@router.get("/api/health")
@router.get("/health")
async def health_check():
    """Health check endpoint for service status verification."""
    return {
        "status": "ok",
        "service": "eventmocha-agent-svc",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
