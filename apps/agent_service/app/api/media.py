"""Media API router for EventMocha.

Provides REST endpoints for:
- Fetching event media galleries with user authorization checks
- Requesting GCS signed upload URLs for direct client-to-storage uploads
- Recording uploaded media asset metadata with creator identification
- Local development file upload emulation
"""

import logging
from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, Request, HTTPException, status

from app.api.auth import get_current_user
from app.services.storage_service import storage_svc
from app.services.firestore_service import (
    save_media_asset,
    get_media_for_event,
    get_event_by_id,
)
from app.utils.constants import SIGNED_URL_EXPIRATION_MINUTES

logger = logging.getLogger(__name__)

router = APIRouter(tags=["media"])


@router.get("/api/events/{event_id}/media")
async def get_event_media(
    event_id: str,
    session_id: Optional[str] = Query(None, description="Optional session filter"),
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Fetch all generated and uploaded media records for an event owned by the user."""
    user_id = user["uid"]
    
    try:
        event_dict = await get_event_by_id(event_id)
        if not event_dict:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Event not found",
            )
        if event_dict.get("created_by") != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to view this event's media",
            )

        assets = await get_media_for_event(event_id, session_id=session_id)
        return {"media_assets": assets}
    except HTTPException:
        raise
    except Exception as error_message:
        logger.error(f"Failed to fetch media for event {event_id}: {error_message}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to load media assets",
        )


@router.post("/api/events/{event_id}/media")
async def record_user_uploaded_media(
    event_id: str,
    request: Request,
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Record metadata for a file uploaded by the user via signed URL.
    
    Expected body shape:
    { "session_id": str, "gcs_path": str, "asset_type": str, "mime_type": str, "title": str }
    """
    user_id = user["uid"]

    try:
        event_dict = await get_event_by_id(event_id)
        if not event_dict:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Event not found",
            )
        if event_dict.get("created_by") != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to add media to this event",
            )

        request_body = await request.json()
        asset_id = await save_media_asset({
            "event_id": event_id,
            "session_id": request_body.get("session_id"),
            "created_by": user_id,
            "source": "user_upload",
            "asset_type": request_body.get("asset_type", "image"),
            "subtype": None,
            "parent_asset_id": None,
            "gcs_path": request_body.get("gcs_path"),
            "content_category": "attachment",
            "title": request_body.get("title", "User Upload"),
            "mime_type": request_body.get("mime_type", "application/octet-stream"),
            "rich_content": None,
            "subject": None,
        })
        return {"status": "success", "asset_id": asset_id}
    except HTTPException:
        raise
    except Exception as error_message:
        logger.error(f"Failed to save user media asset record for event {event_id}: {error_message}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to record uploaded media",
        )


@router.get("/api/media/signed-url")
async def get_signed_url(
    event_id: str = Query(..., description="ID of the event to store the media under"),
    session_id: str = Query(..., description="ID of the chat session"),
    object_name: str = Query(..., description="Name of the file to upload (e.g. image.jpg)"),
    content_type: str = Query(..., description="MIME type of the file (e.g. image/jpeg)"),
    user: Dict[str, Any] = Depends(get_current_user),
):
    """Generate a secure, time-limited signed URL for direct frontend uploads to Cloud Storage."""
    user_id = user["uid"]

    try:
        event_dict = await get_event_by_id(event_id)
        if not event_dict:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Event not found",
            )
        if event_dict.get("created_by") != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to upload media to this event",
            )

        # Store originals under a dedicated path prefix grouped by session_id as well
        dest_path = f"originals/{event_id}/{session_id}/{object_name}"
        signed_url = storage_svc.generate_signed_upload_url(
            dest_path=dest_path,
            content_type=content_type,
            expiration_minutes=SIGNED_URL_EXPIRATION_MINUTES,
        )

        # The frontend will PUT to `signed_url`. 
        # After successful upload, the final GS URI will be f"gs://<bucket>/{dest_path}"
        # The frontend should echo this GS URI back over the WebSocket.
        return {
            "signed_url": signed_url,
            "dest_path": dest_path,
        }
    except HTTPException:
        raise
    except Exception as error_message:
        logger.error(f"Failed to generate signed URL for {object_name}: {error_message}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate upload URL: {error_message}",
        )


@router.put("/api/media/local/upload")
async def local_upload(request: Request, dest_path: str = Query(...)):
    """Local-only endpoint mimicking a GCS signed URL PUT upload."""
    if storage_svc.is_local:
        body_data = await request.body()
        content_type = request.headers.get("content-type", "application/octet-stream")
        storage_svc.upload_bytes(body_data, dest_path, content_type)
        return {"status": "success"}
    return {"status": "ignored"}
