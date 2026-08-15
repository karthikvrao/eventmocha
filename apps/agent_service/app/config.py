import os
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    agent_app_name: str = "eventmocha_agent"
    runtime_env: str = "local"  # local | production
    
    # Models
    model_orchestrator: str = "gemini-2.5-flash"
    model_audio_orchestrator: str = "gemini-2.5-flash"
    
    # Google Cloud
    google_cloud_project: str = os.getenv("GOOGLE_CLOUD_PROJECT", "eventmocha-dev")
    google_cloud_location: str = os.getenv("GOOGLE_CLOUD_LOCATION", "us-central1")
    agent_engine_location: str = os.getenv("AGENT_ENGINE_LOCATION", "us-central1")
    agent_engine_id: str = os.getenv("AGENT_ENGINE_ID", "")
    
    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
