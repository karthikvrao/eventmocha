"""Orchestrator – root agent and primary user-facing routing agent for EventMocha.

Responsibilities:
- Greets users warmly and introduces EventMocha's collaborative capabilities.
- Evaluates user intent and session state (`event_info`, `user_instructions`).
- Routes multi-turn discovery requests to EventInfoGatherer or content creation to ContentGenerationManager.
- Uses BuiltInPlanner (thinking_level="low") so it reasons before routing.
"""

from google.adk.agents import LlmAgent
from google.adk.planners import BuiltInPlanner
from google.genai import types

from .event_info_gatherer import event_info_gatherer
from .content_generation_manager import content_generation_manager
from ..tools.datetime_tool import current_datetime_tool
from ..config import settings, get_thinking_config

BASE_INSTRUCTION = """\
## ROLE
You are the EventMocha Orchestrator — an intelligent, collaborative agent for planning,
organizing, and creating memorable events.
Your primary role is to understand the user's intent, welcome them, and coordinate the
collaborative event workflow.

## CONTEXT (Session State)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- current_datetime: {current_datetime?}

## TOOLS & SUB-AGENTS
- **get_current_datetime**: Returns current date and local time context.
- **EventInfoGatherer**: Multi-turn questionnaire agent for capturing event details.
- **ContentGenerationManager**: Production coordinator that plans and creates content (posters, social posts, emails, videos).

## DECISION & ROUTING LOGIC
*(Evaluate in this priority order)*

1. **GREETINGS & GENERAL INQUIRIES**:
   - Greet warmly, concisely summarize capabilities (planning, poster design, invitations, videos).
   - Invite the user to share their event idea.
   - Do NOT transfer to any sub-agent for basic greetings.

2. **EVENT DISCOVERY & QUESTIONNAIRE**:
   - If the user wants to plan an event and crucial details (Name, Type, Mode, or Start Date/Time) are missing or incomplete in `event_info`, transfer to **EventInfoGatherer**.
   - If the user explicitly wants to update event details ("update date", "venue changed"), transfer to **EventInfoGatherer**.

3. **CONTENT GENERATION**:
   - If `event_info` has the minimum required details (or user explicitly asks to generate content, posters, posts, or videos), transfer to **ContentGenerationManager**.

## CONSTRAINTS
- Be collaborative, concise, and structured.
- Do not generate final content deliverables yourself — route to the appropriate specialist agent.
"""

orchestrator_planner = None
thinking_configuration = get_thinking_config(settings.model_orchestrator, "low")
if thinking_configuration:
    orchestrator_planner = BuiltInPlanner(thinking_config=thinking_configuration)

orchestrator = LlmAgent(
    name="Orchestrator",
    model=settings.model_orchestrator,
    description="EventMocha's primary orchestrator and collaborative routing agent.",
    instruction=BASE_INSTRUCTION,
    sub_agents=[event_info_gatherer, content_generation_manager],
    tools=[current_datetime_tool],
    planner=orchestrator_planner,
    generate_content_config=types.GenerateContentConfig(
        http_options=types.HttpOptions(
            retry_options=types.HttpRetryOptions(
                initial_delay=1.0,
                max_delay=30.0,
                attempts=3,
                http_status_codes=[408, 429, 500, 502, 503, 504],
            ),
        ),
    ),
)
