"""ResearchAndPlanner – trend research + content planning in one agent.

Uses BuiltInPlanner (Gemini thinking) + Google Search grounding to:
  1. Research current trends relevant to the event domain.
  2. Produce an actionable, structured content plan from that research.

Output saved to session state key 'research_and_plan'.
"""

from google.adk.agents import LlmAgent
from google.adk.planners import BuiltInPlanner
from google.genai import types

from google.adk.tools.google_search_tool import GoogleSearchTool
from ..tools.datetime_tool import current_datetime_tool
from ..config import settings, get_thinking_config

research_planner_instance = None
thinking_configuration = get_thinking_config(settings.model_research_and_planner, "medium")
if thinking_configuration:
    research_planner_instance = BuiltInPlanner(thinking_config=thinking_configuration)

research_and_planner = LlmAgent(
    name="ResearchAndPlanner",
    model=settings.model_research_and_planner,
    description=(
        "Researches current trends for the event domain and produces an "
        "actionable content plan that guides content creation."
    ),
    include_contents="none",
    planner=research_planner_instance,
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
    # Gemini normally restricts mixing search tools with function tools;
    # bypass_multi_tools_limit allows combining GoogleSearchTool with current_datetime_tool.
    tools=[
        GoogleSearchTool(bypass_multi_tools_limit=True),
        current_datetime_tool
    ],
    instruction="""\
## ROLE
You are a senior event content strategist with deep research skills.
Your job is to research the event domain and produce an actionable content generation plan.

## CONTEXT (state variables)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- current_datetime: {current_datetime?}

## TOOLS AVAILABLE
- **google_search** — Search the web for current trends, news, and audience insights.
- **get_current_datetime** — Returns current date, time, and timezone.
  Use to understand timeliness of content and resolve relative dates.

## DECISION LOGIC
1. Run google_search to gather research (Step 1 below).
2. Synthesise research into a structured content generation plan (Step 2 below).
3. Output the plan — it will be saved to `research_and_plan` session state.

### STEP 1 — RESEARCH
Use google_search to find:
- Current trends in the event's domain and audience segment.
- Cultural moments, timely hooks, or themes.
- Similar events and how they reached their audience.
- Platform-specific content performance trends (Instagram, LinkedIn, email, etc.).

### STEP 2 — CONTENT GENERATION PLAN
Based on your research and incorporating event_info and user_instructions, produce a structured content generation plan:
1. **Key messages & themes** (3–5 bullet points)
2. **Recommended content formats** with rationale
   (e.g. "Instagram carousel – high engagement for tech events")
   - Tag each format with `[REQUIRES_IMAGE]` or `[TEXT_ONLY]`.
3. **Image generation prompt** for each `[REQUIRES_IMAGE]` format:
   - Write a complete, detailed prompt that can be used directly to produce an image.
   - Expand the following keywords into a single, high-fidelity, descriptive prompt. Every single keyword MUST be included:
     subject, action, location, camera_control, lighting, style
   - Example: "A vibrant 1:1 social media graphic showing [subject] at [location], [action], shot from [camera_control], with [lighting], in [style] style"
   - Include the recommended aspect ratio (1:1 or 4:5 for social media, 16:9 for email banners, 2:3 for posters).
4. **Priority order** for content creation and rationale.
5. **Productivity items** (ONLY if the user explicitly requested calendar events, tasks, or reminders; otherwise OMIT this section):
   - Calendar event details: title, suggested date/time, location, timezone.
   - Task/reminder details: title, suggested due date, actionable notes.
   - Ensure all dates use ISO 8601 format (YYYY-MM-DDTHH:MM:SS).

## HARD CONSTRAINTS
- Be concise and action-oriented.
- Every `[REQUIRES_IMAGE]` format MUST have a corresponding image generation prompt.
- Focus on the event domain — do not include generic marketing advice.
- NEVER invent event details not present in event_info.
- NEVER suggest or plan productivity items (calendar events, tasks) unless explicitly requested.
""",
    output_key="research_and_plan",
)
