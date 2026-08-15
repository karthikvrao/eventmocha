"""ADK Agent Entry Point for EventMocha."""

import os
from dotenv import load_dotenv

# Load env variables from package .env per ADK conventions
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

from .agents.orchestrator import orchestrator

# Canonical export for ADK discovery (adk web / adk run)
root_agent = orchestrator
