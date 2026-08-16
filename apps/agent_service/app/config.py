import os
from pydantic_settings import BaseSettings, SettingsConfigDict

env_path = os.path.join(os.path.dirname(__file__), ".env")

class Settings(BaseSettings):
    agent_app_name: str = "eventmocha"
    runtime_env: str = "local"  # local | production
    
    # Models for Phase 2 agents
    model_orchestrator: str = "gemini-3.7-flash"
    model_audio_orchestrator: str = "gemini-3.7-flash"
    model_event_info_gatherer: str = "gemini-3.7-flash"
    model_research_and_planner: str = "gemini-3.7-flash"
    
    # Google Cloud
    google_cloud_project: str = os.getenv("GOOGLE_CLOUD_PROJECT", "eventmocha-dev")
    google_cloud_location: str = os.getenv("GOOGLE_CLOUD_LOCATION", "us-central1")
    agent_engine_location: str = os.getenv("AGENT_ENGINE_LOCATION", "us-central1")
    agent_engine_id: str = os.getenv("AGENT_ENGINE_ID", "")
    
    model_config = SettingsConfigDict(
        env_file=env_path,
        env_file_encoding="utf-8",
        extra="ignore"
    )

settings = Settings()
