"""Shared Pydantic models for agent tool outputs and data contracts.

All content-generation AgentTools return structured models so
ContentGenerationManager and ResponseFormatter can compose a cohesive final message.
"""

from datetime import date, datetime
from typing import Any, List, Optional
from pydantic import BaseModel, Field


class RecurrenceRule(BaseModel):
    """Structured recurrence rule for repeating events and tasks.
    
    Matches the fields visible in standard Google Calendar/Tasks UI:
    - Repeats every: frequency + interval
    - Ends: end_date (On) or occurrences (After)
    """
    frequency: str = Field(description="'daily' | 'weekly' | 'monthly' | 'yearly'")
    interval: int = Field(default=1, description="Interval between occurrences (e.g. 1 for every day, 2 for every 2 weeks)")
    end_date: Optional[date] = Field(default=None, description="ISO 8601 date (YYYY-MM-DD) for 'Ends On'")
    occurrences: Optional[int] = Field(default=None, description="Number of occurrences for 'Ends After'")


class CalendarEventDetails(BaseModel):
    """Structured calendar event details for Google Calendar."""
    summary: str = Field(description="Event title")
    description: str = Field(description="Clear description with key details, registration links, etc.")
    start: datetime = Field(description="ISO 8601 start datetime (YYYY-MM-DDTHH:MM:SS)")
    end: datetime = Field(description="ISO 8601 end datetime (YYYY-MM-DDTHH:MM:SS)")
    location: Optional[str] = Field(default=None, description="Venue name, City")
    timezone: str = Field(description="IANA timezone (e.g. America/New_York, Asia/Kolkata)")
    recurrence: Optional[RecurrenceRule] = Field(default=None, description="Optional recurrence rule for repeating events")


class TaskDetails(BaseModel):
    """Structured task details for Google Tasks."""
    title: str = Field(description="Task title")
    notes: Optional[str] = Field(default=None, description="Additional details or checklist items")
    due: datetime = Field(description="ISO 8601 due date (YYYY-MM-DDT00:00:00Z)")
    recurrence: Optional[RecurrenceRule] = Field(default=None, description="Optional recurrence rule for repeating tasks")


class EmailDraftDetails(BaseModel):
    """Structured email draft details for Gmail."""
    subject: str = Field(description="Email subject line")
    body: str = Field(description="Email body text (can be HTML or plaintext)")
    to: Optional[str] = Field(default=None, description="Recipient email address")
    cc: Optional[str] = Field(default=None, description="CC recipient(s)")
    bcc: Optional[str] = Field(default=None, description="BCC recipient(s)")
    thread_id: Optional[str] = Field(default=None, description="Gmail thread ID if replying")


class ProductivityContent(BaseModel):
    """Output schema for ProductivityContentCreator.
    
    ONLY calendar events and tasks. Email drafts are NOT here because
    ProductivityContentCreator must NOT generate email content — that's
    the job of MultimodalContentCreator.
    """
    calendar_events: List[CalendarEventDetails] = Field(
        default_factory=list, description="List of calendar events to create"
    )
    tasks: List[TaskDetails] = Field(
        default_factory=list, description="List of tasks/reminders to create"
    )


class ProductivityActions(BaseModel):
    """Merged productivity actions in the final response.
    
    Used only in FinalResponseData. ContentGenerator merges:
    - calendar_events + tasks from ProductivityContentCreator
    - email_drafts from MultimodalContentCreator
    into this single structure for ContentGenerationManager to dispatch.
    """
    calendar_events: List[CalendarEventDetails] = Field(
        default_factory=list, description="Calendar events from ProductivityContentCreator"
    )
    tasks: List[TaskDetails] = Field(
        default_factory=list, description="Tasks from ProductivityContentCreator"
    )
    email_drafts: List[EmailDraftDetails] = Field(
        default_factory=list,
        description="Email drafts from MultimodalContentCreator, dispatched to draft_gmail_message"
    )


class MultimodalContentData(BaseModel):
    """Inner data payload for MultimodalContent."""
    text: str = Field(description="Clean display text / summary for the chat bubble")
    html_content: str = Field(
        default="",
        description="Full HTML with inline CSS for content card rendering"
    )
    images: List[str] = Field(
        default_factory=list, description="Public GCS image URLs"
    )


class MediaAsset(BaseModel):
    """Represents a single media asset (image/video/document) in a chat response."""
    asset_id: str = Field(description="Unique identifier from Firestore")
    url: Optional[str] = Field(default=None, description="Public HTTPS URL of the asset")
    thumbnail_url: Optional[str] = Field(default=None, description="Optional thumbnail URL")
    asset_type: str = Field(default="image", description="'image' | 'video' | 'document'")
    mime_type: Optional[str] = Field(default="image/jpeg", description="Standard MIME type (e.g. image/jpeg, text/html)")
    title: Optional[str] = Field(default=None, description="Optional display title")
    content_category: Optional[str] = Field(default=None, description="Category (poster, email, social_post, video)")
    html_content: Optional[str] = Field(default=None, description="Rich HTML content for cards")
    subject: Optional[str] = Field(default=None, description="Subject line if email")
    version: Optional[int] = Field(default=None, description="Asset version number (1, 2, 3...)")
    root_asset_id: Optional[str] = Field(default=None, description="Lineage root asset ID")
    parent_asset_id: Optional[str] = Field(default=None, description="Immediate predecessor asset ID")
    revision_notes: Optional[str] = Field(default=None, description="Revision summary or critique notes")


class MultimodalContent(BaseModel):
    """Structured output contract for MultimodalContentCreator's after_model_callback."""
    status: str = Field(description="'success' or 'error'")
    data: MultimodalContentData
    media_assets: List[MediaAsset] = Field(default_factory=list)
    email_drafts: List[EmailDraftDetails] = Field(
        default_factory=list,
        description="Structured email drafts parsed from HTML output"
    )
    metadata: dict = Field(default_factory=dict)


class WorkspaceActionResult(BaseModel):
    """Result of a Google Workspace action (calendar, tasks, email draft).
    
    Returned by MCP tool calls and included in the final response
    so the frontend can display success/failure indicators.
    """
    action_type: str = Field(description="'calendar_event' | 'task' | 'email_draft'")
    status: str = Field(description="'success' | 'error' | 'skipped'")
    message: str = Field(default="", description="Friendly status message (e.g. 'Event created', 'Task added')")
    link: Optional[str] = Field(default=None, description="Link to the created item (e.g. calendar event URL)")
    error_message: Optional[str] = Field(default=None, description="Error detail if status is 'error'")


class FinalResponseData(BaseModel):
    """The core text data of the final response."""
    text: str = Field(description="The primary markdown text content.")
    html_content: Optional[str] = Field(
        default=None,
        description="Full HTML with inline CSS for content card rendering (from MultimodalContentCreator)"
    )
    productivity_actions: Optional[ProductivityActions] = Field(
        default=None,
        description="Merged workspace actions: calendar events + tasks (from PCC) and email drafts (from MCC)."
    )


class FinalResponse(BaseModel):
    """The top-level schema for events delivered to chat.py."""
    data: FinalResponseData
    media_assets: List[MediaAsset] = Field(
        default_factory=list, 
        description="List of all generated media objects."
    )
    workspace_results: List[WorkspaceActionResult] = Field(
        default_factory=list,
        description="Results of executed workspace actions."
    )


class ContentToolResult(BaseModel):
    """Standard output schema for all content-generation AgentTools."""
    status: str = Field(description="'success' or 'error'")
    data: Any = Field(
        description="Primary output: text copy, image bytes/URL, video GCS URL, etc."
    )
    metadata: dict = Field(
        default_factory=dict,
        description="Contextual info used by ContentGenerationManager.",
    )
    media_assets: List[dict] = Field(default_factory=list)
