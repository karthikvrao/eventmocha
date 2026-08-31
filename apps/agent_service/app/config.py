import os
import sys
import logging
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import ValidationError, model_validator
from google.genai import types

logger = logging.getLogger(__name__)

environment_file_path = os.path.join(os.path.dirname(__file__), ".env")


class Settings(BaseSettings):
    """Central application and cloud configuration settings."""
    google_cloud_project: str = "eventmocha-dev"
    google_cloud_location: str = "global"
    # Separate location for the audio/Live API model. Defaults to google_cloud_location.
    # Useful when GOOGLE_CLOUD_LOCATION=global (for gemini-3.x image models) but the
    # Live API audio model (gemini-live-*) is only available in specific regions.
    google_cloud_voice_model_location: str | None = None
    gcs_bucket_name: str = "eventmocha-media"
    firebase_project_id: str = "eventmocha-dev"
    agent_app_name: str = "eventmocha"
    runtime_env: str = "local"  # "local" | "production"
    # Vertex AI Agent Engine instance ID — required when RUNTIME_ENV=production
    # to enable VertexAiSessionService for persistent session storage.
    # Create one via: vertexai.Client().agent_engines.create()
    agent_engine_id: str = ""
    agent_engine_location: str | None = None
    google_application_credentials: str | None = None
    
    # Google Workspace MCP & OAuth Configuration
    workspace_mcp_url: str = "http://localhost:8080/mcp"
    workspace_mcp_tools: str = "manage_event,manage_task,draft_gmail_message,list_task_lists"
    workspace_redirect_uri: str = "http://localhost:8000/api/auth/workspace/callback"
    google_oauth_client_id: str = ""
    google_oauth_client_secret: str = ""
    token_encryption_key: str = ""
    frontend_origin: str = "http://localhost:5173"
    enable_video_gen: bool = True

    # OAuth environment configuration for Google Workspace
    oauthlib_relax_token_scope: str = "1"
    oauthlib_insecure_transport: str | None = None

    # Model configuration for agents
    model_orchestrator: str = "gemini-3.7-flash"
    model_voice_orchestrator: str = "gemini-live-2.5-flash-native-audio"
    model_event_info_gatherer: str = "gemini-3.7-flash"
    model_research_and_planner: str = "gemini-3.7-flash"
    model_content_generation_manager: str = "gemini-3.7-flash"
    model_response_formatter: str = "gemini-3.7-flash"
    model_multimodal_content_creator: str = "gemini-3.7-flash"
    model_productivity_content_creator: str = "gemini-3.7-flash"
    model_video_generator: str = "gemini-3.7-flash"
    model_image_generation: str = "gemini-3.1-flash-image"
    model_video_generation: str = "veo-3.1-fast-generate-001"

    # Voice / Live API configuration
    voice_mode_enabled: bool = False
    voice_name: str = "Charon"  # Default voice for Live API

    @model_validator(mode="after")
    def configure_environment(self) -> "Settings":
        """Fallback derived locations and export third-party library environment variables."""
        if not self.agent_engine_location:
            self.agent_engine_location = self.google_cloud_location
        if not self.google_cloud_voice_model_location:
            self.google_cloud_voice_model_location = self.google_cloud_location

        # Sync OAuth library flags to os.environ for oauthlib internals
        os.environ["OAUTHLIB_RELAX_TOKEN_SCOPE"] = self.oauthlib_relax_token_scope
        if self.oauthlib_insecure_transport is not None:
            os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = self.oauthlib_insecure_transport
        elif self.runtime_env == "local":
            os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1"

        return self

    model_config = SettingsConfigDict(
        env_file=environment_file_path,
        env_file_encoding="utf-8",
        # Allow extra environment variables not defined here
        extra="ignore"
    )


try:
    settings = Settings()
    logger.info(
        f"Settings initialized: runtime_env={settings.runtime_env}, "
        f"project={settings.google_cloud_project}, "
        f"voice_model={settings.model_voice_orchestrator}, "
        f"image_model={settings.model_image_generation}"
    )
except ValidationError as validation_error:
    print("\n❌ CONFIGURATION ERROR: Missing or invalid environment variables.", file=sys.stderr)
    for error_detail in validation_error.errors():
        field_name = ".".join(str(location_step) for location_step in error_detail["loc"])
        print(f"  - {field_name}: {error_detail['msg']}", file=sys.stderr)
    print("\nPlease verify your .env file or environment variables.\n", file=sys.stderr)
    sys.exit(1)


def get_thinking_config(
    model_name: str, 
    level: types.ThinkingLevel = types.ThinkingLevel.LOW
) -> types.ThinkingConfig | None:
    """Returns a ThinkingConfig if the model supports thinking/reasoning, else None."""
    model_name_lower = model_name.lower()
    
    # 1. Models that do not support thinking configs at all
    if "gemini-1.5" in model_name_lower:
        return None
        
    # 2. Gemini 2.5 series uses thinking_budget
    if "gemini-2.5" in model_name_lower:
        budget = 1024
        if level == types.ThinkingLevel.MINIMAL:
            budget = 512
        elif level == types.ThinkingLevel.MEDIUM:
            budget = 2048
        elif level == types.ThinkingLevel.HIGH:
            budget = 4096
        return types.ThinkingConfig(thinking_budget=budget, include_thoughts=False)
        
    # 3. Gemini 3.x series or reasoning models (including preview, models with "thinking" or "pro" in the name)
    if "gemini-3" in model_name_lower or "thinking" in model_name_lower or "pro" in model_name_lower:
        return types.ThinkingConfig(thinking_level=level, include_thoughts=False)
        
    # Fallback for other models: if it contains "flash" but not 2.5/3.x, and no "thinking",
    # it probably doesn't support thinking
    if "flash" in model_name_lower:
        return None
        
    return types.ThinkingConfig(thinking_level=level, include_thoughts=False)
