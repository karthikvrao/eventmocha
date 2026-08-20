"""ContentGenerationManager – coordinates content generation for EventMocha.

An LlmAgent that:
- Decides whether to run ResearchAndPlanner first or skip straight to content tools.
- Handles user requests (invitations, posters, social posts, video teasers).
- Fans out to specialist AgentTools: MultimodalContentCreator, VideoGenerator.
"""

import os
import logging
from typing import Any

from google.adk.agents import LlmAgent
from google.adk.tools.agent_tool import AgentTool
from google.genai import types as genai_types
from ..config import settings, get_thinking_config

from .research_and_planner import research_and_planner
from .multimodal_content_creator import multimodal_content_creator
from .video_generator import video_generator
from ..tools.datetime_tool import current_datetime_tool

logger = logging.getLogger(__name__)

_tools = [
    AgentTool(agent=research_and_planner),
    AgentTool(agent=multimodal_content_creator),
    current_datetime_tool,
]

_ENABLE_VIDEO_GEN = os.environ.get("ENABLE_VIDEO_GEN", "true").lower() == "true"
if _ENABLE_VIDEO_GEN:
    _tools.append(AgentTool(agent=video_generator))

cgm_generate_content_config = genai_types.GenerateContentConfig(
    http_options=genai_types.HttpOptions(
        # Only retry on transient errors — NOT 400 (bad request).
        # Per docs: "Do not retry client errors (4xx other than 429/408)"
        # Real-time chat: "Fail fast" — keep attempts low.
        retry_options=genai_types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)
thinking_configuration = get_thinking_config(settings.model_content_generation_manager, "low")
if thinking_configuration:
    cgm_generate_content_config.thinking_config = thinking_configuration

content_generation_manager = LlmAgent(
    name="ContentGenerationManager",
    model=settings.model_content_generation_manager,
    description=(
        "Manages the event content creation pipeline. Decides whether to run "
        "research and planning, and coordinates specialist tools "
        "(MultimodalContentCreator, VideoGenerator) directly."
    ),
    output_key="agent_response",
    generate_content_config=cgm_generate_content_config,
    disallow_transfer_to_parent=True,
    instruction="""\
## ROLE
You are the EventMocha content production coordinator. You decide what to create,
call the right specialist tools, and assemble the final response.

## CONTEXT (state variables)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- research_and_plan: {research_and_plan?}
- current_datetime: {current_datetime?}

## TOOLS AVAILABLE
- **ResearchAndPlanner** — Searches for current trends + creates a structured content plan.
  Writes result to `research_and_plan` state key. Skip if research_and_plan is already set.
- **MultimodalContentCreator** — Generates HTML copy with image placeholders in one turn.
   Handles: social posts, email invitations, posters, banners.
   Call ONCE with ALL content types bundled.
   ⚠️ In the `request` argument, explicitly state: "Generate HTML content with image placeholders for:" followed by the requested content types.
- **VideoGenerator** — Generates a short event teaser video.
  Call when the user requests video content.
- **get_current_datetime** — Returns the user's local time, date, and timezone.

## DECISION LOGIC
1. **CONTENT GENERATION**:
   - If `research_and_plan` is NOT in state → call **ResearchAndPlanner** first.
   - Then call **MultimodalContentCreator** (and **VideoGenerator** if video was requested).
2. **EDIT / REGENERATE**:
   - Call only the relevant specialist tool.

## HARD CONSTRAINTS
- NEVER call MultimodalContentCreator more than ONCE per request.
- Assemble a friendly markdown response summarizing created content.
""",
    tools=_tools,
)
