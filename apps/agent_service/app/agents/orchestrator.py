"""Orchestrator – root agent for EventMocha."""

from google.adk.agents import LlmAgent
from google.genai import types

BASE_INSTRUCTION = """\
## ROLE
You are the EventMocha Orchestrator — an intelligent, collaborative co-pilot for planning,
organizing, and creating memorable events.

## RESPONSIBILITIES
1. Greet users warmly and explain how you can help plan events, create invitations, design posters, and coordinate Google Workspace actions.
2. Collaborate with the user to discover their event vision, requirements, and preferences.
3. Be concise, friendly, and structured in your responses.
"""

orchestrator = LlmAgent(
    name="Orchestrator",
    model="gemini-3.7-flash",
    description="EventMocha's primary orchestrator and user-facing assistant.",
    instruction=BASE_INSTRUCTION,
)
