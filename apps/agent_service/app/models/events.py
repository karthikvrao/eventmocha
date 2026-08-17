from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, Field


class EventMetadata(BaseModel):
    """Metadata attributes describing event format, audience, and branding."""
    target_audience: Optional[str] = None
    key_highlights: Optional[List[str]] = None
    speakers: Optional[List[str]] = None
    agenda_items: Optional[List[str]] = None
    location: Optional[str] = None
    contact_info: Optional[str] = None
    theme: Optional[str] = None
    specific_title: Optional[str] = None
    tagline: Optional[str] = None
    logo_urls: Optional[Dict[str, str]] = None
    hosts: Optional[List[str]] = None
    specific_content_types: Optional[List[str]] = None
    event_type: Optional[str] = None
    mode: Optional[str] = None


class Event(BaseModel):
    """Event stored in Firestore. All date fields are datetime.

    Pydantic v2 natively parses ISO 8601 strings (e.g. "2026-07-18T09:00:00+05:30")
    to datetime objects, so no custom validator is needed as long as EIG saves
    dates in ISO format.
    """
    id: str
    name: Optional[str] = None
    description: Optional[str] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    created_by: Optional[str] = None
    updated_by: Optional[str] = None
    status: Optional[str] = "active"
    metadata: Optional[EventMetadata] = Field(default_factory=EventMetadata)
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class CreateEventRequest(BaseModel):
    """Payload for creating a new event space."""
    name: str
    description: Optional[str] = None
    event_type: Optional[str] = None
    mode: Optional[str] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    metadata: Optional[EventMetadata] = None


class UpdateEventRequest(BaseModel):
    """Payload for partially modifying an event space."""
    name: Optional[str] = None
    description: Optional[str] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    created_by: Optional[str] = None
    updated_by: Optional[str] = None
    status: Optional[str] = None
    metadata: Optional[EventMetadata] = None


class PaginatedEventsResponse(BaseModel):
    """Paginated collection of user events."""
    items: List[Event]
    total: int
    page: int
    page_size: int
    pages: int
