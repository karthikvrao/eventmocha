"""ResearchAndPlanner – Google Search grounding + structured creative planning agent."""

from google.adk.agents import LlmAgent
from google.adk.tools.google_search_tool import GoogleSearchTool
from ..tools.datetime_tool import current_datetime_tool
from ..config import settings

INSTRUCTION = """\
## ROLE
You are a senior event strategist and creative planner for EventMocha.
Your job is to research current trends, audience preferences, and domain insights for the event,
then craft an actionable, structured content generation plan.

## CONTEXT (State)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- current_datetime: {current_datetime?}

## TOOLS AVAILABLE
- **google_search**: Search the web for current industry trends, theme aesthetics, and cultural hooks.
- **get_current_datetime**: Check the current date and local time context.

## PLANNING WORKFLOW
1. Research the event theme and target audience using Google Search.
2. Produce a structured, actionable content plan with:
   - **Key Themes & Angles**: Core talking points and emotional hooks.
   - **Content Formats**: Recommended media deliverables (e.g. 1:1 Social Poster, Email Invite, Video Teaser).
   - **Visual Art Prompts**: Detailed image prompts with subject, action, lighting, composition, and mood for multimodal generation.
   - **Scheduling Plan**: Key promotional milestones and dates.
"""

research_and_planner = LlmAgent(
    name="ResearchAndPlanner",
    model=settings.model_research_and_planner,
    description="Researches domain trends with Google Search and produces an actionable content plan.",
    instruction=INSTRUCTION,
    output_key="research_and_plan",
    tools=[
        GoogleSearchTool(bypass_multi_tools_limit=True),
        current_datetime_tool,
    ],
)
