import logging
import uuid
from datetime import datetime
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..models.events import (
    CreateEventRequest,
    Event,
    EventMetadata,
    PaginatedEventsResponse,
    UpdateEventRequest,
)
from ..services import event_storage
from .auth import get_current_user

router = APIRouter(prefix="/api/events", tags=["events"])
logger = logging.getLogger(__name__)


@router.get("", response_model=PaginatedEventsResponse)
async def list_events(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: Dict[str, Any] = Depends(get_current_user),
) -> PaginatedEventsResponse:
    """List authenticated user events sorted by updated date descending."""
    user_id = user["uid"]
    offset_value = (page - 1) * page_size

    try:
        events_data = await event_storage.list_events_for_user(
            user_id=user_id,
            offset=offset_value,
            limit=page_size
        )
        total_count = await event_storage.count_events_for_user(user_id=user_id)
    except Exception as error_message:
        logger.error(f"Failed to fetch events for user {user_id}: {error_message}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to fetch events",
        )

    total_pages = (total_count + page_size - 1) // page_size if page_size > 0 else 0
    event_items = [Event(**event_dict) for event_dict in events_data]

    return PaginatedEventsResponse(
        items=event_items,
        total=total_count,
        page=page,
        page_size=page_size,
        pages=total_pages,
    )


@router.post("", response_model=Event, status_code=status.HTTP_201_CREATED)
async def create_event(
    payload: CreateEventRequest,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Event:
    """Create a new event space."""
    user_id = user["uid"]
    current_timestamp = datetime.utcnow()
    generated_id = f"evt-{uuid.uuid4().hex[:8]}"

    event_metadata_dict = payload.metadata.model_dump() if payload.metadata else {}
    if payload.event_type and not event_metadata_dict.get("event_type"):
        event_metadata_dict["event_type"] = payload.event_type
    if payload.mode and not event_metadata_dict.get("mode"):
        event_metadata_dict["mode"] = payload.mode

    new_event_dict = {
        "id": generated_id,
        "name": payload.name,
        "description": payload.description,
        "start_time": payload.start_time,
        "end_time": payload.end_time,
        "created_by": user_id,
        "updated_by": user_id,
        "status": "active",
        "metadata": event_metadata_dict,
        "created_at": current_timestamp,
        "updated_at": current_timestamp,
    }

    try:
        saved_record = await event_storage.save_event(new_event_dict)
        return Event(**saved_record)
    except Exception as error_message:
        logger.error(f"Failed to create event: {error_message}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to create event",
        )


@router.get("/{event_id}", response_model=Event)
async def get_event(
    event_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Event:
    """Fetch details for a specific event space."""
    existing_record = await event_storage.get_event_by_id(event_id)
    if existing_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Event '{event_id}' not found",
        )
    return Event(**existing_record)


@router.patch("/{event_id}", response_model=Event)
async def update_event(
    event_id: str,
    payload: UpdateEventRequest,
    user: Dict[str, Any] = Depends(get_current_user),
) -> Event:
    """Partially update an existing event owned by the authenticated user."""
    user_id = user["uid"]
    existing_record = await event_storage.get_event_by_id(event_id)

    if existing_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Event '{event_id}' not found",
        )

    if existing_record.get("created_by") != user_id and existing_record.get("created_by") != "dev-user":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this event",
        )

    update_fields = {
        field_key: field_val
        for field_key, field_val in payload.model_dump(exclude_unset=True).items()
        if field_val is not None
    }

    if not update_fields:
        return Event(**existing_record)

    update_fields["updated_at"] = datetime.utcnow()
    update_fields["updated_by"] = user_id

    existing_record.update(update_fields)
    saved_record = await event_storage.save_event(existing_record)
    return Event(**saved_record)


@router.delete("/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: str,
    user: Dict[str, Any] = Depends(get_current_user),
) -> None:
    """Delete an event space."""
    user_id = user["uid"]
    existing_record = await event_storage.get_event_by_id(event_id)

    if existing_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Event '{event_id}' not found",
        )

    if existing_record.get("created_by") != user_id and existing_record.get("created_by") != "dev-user":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to delete this event",
        )

    await event_storage.delete_event_by_id(event_id)
