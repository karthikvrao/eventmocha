import app.patches.adk_schema_fix  # noqa: F401 — must be first (ADK #3424 fix)

import os
import logging
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService, VertexAiSessionService

from .config import settings
from .agent import root_agent, voice_orchestrator
from .api.health import router as health_router
from .api.auth import router as auth_router
from .api.chat import router as chat_router
from .api.voice_chat import router as voice_chat_router
from .api.events import router as events_router
from .api.media import router as media_router
from .api.workspace_auth import router as workspace_auth_router

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# Session service selection
if settings.runtime_env == "production" and settings.agent_engine_id:
    session_service = VertexAiSessionService(
        project=settings.google_cloud_project,
        location=settings.agent_engine_location,
        agent_engine_id=settings.agent_engine_id,
    )
else:
    session_service = InMemorySessionService()

# ADK Runners for text and voice modes
runner = Runner(
    agent=root_agent,
    app_name=settings.agent_app_name,
    session_service=session_service,
)

voice_runner = Runner(
    agent=voice_orchestrator,
    app_name=settings.agent_app_name,
    session_service=session_service,
)

app = FastAPI(
    title="EventMocha Agent Service",
    description="Multi-agent multimodal event experience API",
    version="0.1.0",
)

# CORS configuration
def get_allowed_origins() -> list[str]:
    if settings.runtime_env == "local":
        return ["*"]

    origins = set()
    for origin in settings.frontend_origin.split(","):
        cleaned_origin = origin.strip().rstrip("/")
        if cleaned_origin:
            origins.add(cleaned_origin)

    if settings.google_cloud_project:
        origins.add(f"https://{settings.google_cloud_project}.web.app")
        origins.add(f"https://{settings.google_cloud_project}.firebaseapp.com")

    return list(origins)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Attach runtime singletons to FastAPI application state for WebSocket / Routers to access
app.state.runner = runner
app.state.voice_runner = voice_runner
app.state.session_service = session_service

# Register API routers
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(voice_chat_router)
app.include_router(events_router)
app.include_router(media_router)
app.include_router(workspace_auth_router)

if settings.runtime_env == "local":
    from fastapi.staticfiles import StaticFiles
    local_media_directory = "/tmp/eventmocha_media"
    os.makedirs(local_media_directory, exist_ok=True)
    app.mount("/media/local", StaticFiles(directory=local_media_directory), name="local_media")
