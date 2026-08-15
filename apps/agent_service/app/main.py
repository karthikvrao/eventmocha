import os
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService, VertexAiSessionService

from .config import settings
from .agent import root_agent
from .api import health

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

runner = Runner(
    agent=root_agent,
    app_name=settings.agent_app_name,
    session_service=session_service,
)

app = FastAPI(
    title="EventMocha Agent Service",
    description="Multi-agent multimodal collaborative event experience service",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.state.runner = runner
app.state.session_service = session_service

app.include_router(health.router, tags=["Health"])

@app.get("/")
async def root():
    return {"message": "Welcome to EventMocha Agent Service ☕🎪", "status": "running"}
