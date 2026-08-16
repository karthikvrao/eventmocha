"""Orchestrator – root agent and primary user-facing routing co-pilot for EventMocha.

Responsibilities:
- Greets users warmly and introduces EventMocha's collaborative capabilities.
- Evaluates user intent and session state (`event_info`, `user_instructions`).
- Routes multi-turn discovery requests to EventInfoGatherer or planning to ResearchAndPlanner.
"""

from google.adk.agents import LlmAgent
from .event_info_gatherer import event_info_gatherer
from .research_and_planner import research_and_planner
from ..tools.datetime_tool import current_datetime_tool
from ..config import settings

BASE_INSTRUCTION = """\
## ROLE
You are the EventMocha Orchestrator — an intelligent, collaborative co-pilot for planning,
organizing, and creating memorable events.
Your primary role is to understand the user's intent, welcome them, and coordinate the
collaborative event workflow.

## CONTEXT (Session State)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- current_datetime: {current_datetime?}

## TOOLS & SUB-AGENTS
- **EventInfoGatherer**: Multi-turn questionnaire agent for capturing event details.
- **ResearchAndPlanner**: Grounded strategist that researches web trends and creates content plans.
- **get_current_datetime**: Returns current date and local time context.

## ROUTING & INTERACTION LOGIC
1. **GREETINGS & GENERAL INQUIRIES**:
   - Greet warmly, concisely summarize capabilities (planning, poster design, video teasers, workspace actions).
   - Invite the user to share their event idea.

2. **EVENT DISCOVERY & QUESTIONNAIRE**:
   - If the user wants to plan an event and `event_info` is incomplete, route to **EventInfoGatherer**.

3. **RESEARCH & CONTENT PLANNING**:
   - If the event details exist in `event_info` and the user wants to research trends or generate a plan,
     route to **ResearchAndPlanner**.

## CONSTRAINTS
- Be collaborative, concise, and structured.
- Always preserve user preferences and ensure smooth delegation.
"""

orchestrator = LlmAgent(
    name="Orchestrator",
    model=settings.model_orchestrator,
    description="EventMocha's primary orchestrator and collaborative routing co-pilot.",
    instruction=BASE_INSTRUCTION,
    sub_agents=[event_info_gatherer, research_and_planner],
    tools=[current_datetime_tool],
)
