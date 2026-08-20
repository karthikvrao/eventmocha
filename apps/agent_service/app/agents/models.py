"""Shared Pydantic models for agent tool outputs and data contracts.

All content-generation AgentTools return a ContentToolResult so
ContentGenerationManager can compose a cohesive final message from structured data.
"""

from typing import Any, List, Optional
from pydantic import BaseModel, Field


class EmailDraftDetails(BaseModel):
    """Structured email draft details for Gmail."""
    subject: str = Field(description="Email subject line")
    body: str = Field(description="Email body text (can be HTML or plaintext)")
    to: Optional[str] = Field(default=None, description="Recipient email address")
    cc: Optional[str] = Field(default=None, description="CC recipient(s)")
    bcc: Optional[str] = Field(default=None, description="BCC recipient(s)")
    thread_id: Optional[str] = Field(default=None, description="Gmail thread ID if replying")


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
    asset_type: str = Field(description="'image' | 'video' | 'document'")
    mime_type: str = Field(description="Standard MIME type (e.g. image/jpeg, text/html)")
    title: Optional[str] = Field(default=None, description="Optional display title")
    content_category: Optional[str] = Field(default=None, description="Category (poster, email, social_post, video)")
    html_content: Optional[str] = Field(default=None, description="Rich HTML content for cards")
    subject: Optional[str] = Field(default=None, description="Subject line if email")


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


class ContentToolResult(BaseModel):
    """Standard output schema for all content-generation AgentTools.

    Attributes:
        status: 'success' or 'error'.
        data: Primary payload — text copy, image bytes/URL, video GCS URL, etc.
        metadata: Contextual info used by ContentGenerationManager.
    """
    status: str = Field(description="'success' or 'error'")
    data: Any = Field(
        description="Primary output: text copy, image bytes/URL, video GCS URL, etc."
    )
    metadata: dict = Field(
        default_factory=dict,
        description="Contextual info: content_type, formats_included, image_count, "
            "resolution, notes — used by ContentGenerator to compose the "
            "final synthesised message.",
    )
    media_assets: List[dict] = Field(default_factory=list)
