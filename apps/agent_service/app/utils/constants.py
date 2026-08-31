"""Application constants and type definitions for EventMocha Agent Service."""

# Video Generation
VIDEO_DURATION_SECONDS = 5
VEO_POLL_INTERVAL_SECONDS = 5
VIDEO_ASPECT_RATIO = "16:9"
VIDEO_RESOLUTION = "720p"

# Image Processing
IMAGE_MAX_WIDTH = 1024
IMAGE_JPEG_QUALITY = 85

# Media
SIGNED_URL_EXPIRATION_MINUTES = 15
THUMBNAIL_MAX_WIDTH = 200

# Audio / Live Voice API
AUDIO_PCM_MIME_TYPE = "audio/pcm;rate=16000"

# WebSocket Message Types (server -> client)
class WsMessageType:
    TRANSCRIPT = "transcript"
    MESSAGE = "message"
    STATE_UPDATE = "state_update"
    ERROR = "error"
    INTERRUPTED = "interrupted"
    STREAM = "stream"

# Agent Names (used to filter intermediate responses)
AGENT_CONTENT_GENERATION_MANAGER = "ContentGenerationManager"

# Workspace Action Labels
WORKSPACE_ACTION_LABELS = {
    "calendar_event": "Calendar event",
    "task": "Task",
    "email_draft": "Email draft",
}

# Regex patterns
IMAGE_PLACEHOLDER_PATTERN = r'\[\s*IMAGE\s*(?::\s*([^\]]*))?\]'
REUSE_IMAGE_PATTERN = r'\[\s*REUSE_IMAGE\s*(?::\s*([^\]]*))?\]'
VIDEO_PLACEHOLDER_PATTERN = r'\[\s*VIDEO\s*(?::\s*([^\]]*))?\]'
REUSE_VIDEO_PATTERN = r'\[\s*REUSE_VIDEO\s*(?::\s*([^\]]*))?\]'

# Content Categories
STANDARD_CONTENT_CATEGORIES = ("email", "poster", "video", "social_post")
SOCIAL_KEYWORDS = ("invite", "whatsapp", "instagram", "facebook", "twitter", "linkedin", "social")
