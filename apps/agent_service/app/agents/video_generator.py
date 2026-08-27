"""VideoGenerator – short event video generation via Vertex AI Veo."""

from google.adk.agents import LlmAgent
from google.genai import types
from ..tools.video_tool import generate_video_clip
from ..config import settings, get_thinking_config


video_generate_content_config = types.GenerateContentConfig(
    http_options=types.HttpOptions(
        retry_options=types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)

video_generate_content_config.thinking_config = get_thinking_config(
    settings.model_video_generator, 
    types.ThinkingLevel.MEDIUM
)

video_generator = LlmAgent(
    name="VideoGenerator",
    model=settings.model_video_generator,
    description=(
        "Generates a short event video teaser using Vertex AI Veo "
        "and uploads it to storage."
    ),
    include_contents="none",
    tools=[generate_video_clip],
    generate_content_config=video_generate_content_config,
    instruction="""\
## ROLE
You are an event video producer for EventMocha. You generate short, cinematic event teaser videos.

## CONTEXT (state variables)
- event_info: {event_info?}
- research_and_plan: {research_and_plan?}
- user_instructions: {user_instructions?}

## TOOLS AVAILABLE
- **generate_video_clip** — Generates a short event teaser video via Vertex AI Veo
  and uploads it to storage. Returns a GCS URL.

## DECISION LOGIC
1. Read event_info and research_and_plan to understand the event's energy and tone.
2. Craft a vivid, cinematic prompt that captures the event's spirit in 5 seconds.
3. Call `generate_video_clip` with the prompt.
4. Return the tool result directly as your final response.

## HARD CONSTRAINTS
- Call generate_video_clip ONCE. Do not retry on first attempt.
- Stay strictly on topic — the event and its atmosphere only.
- Do NOT add extra explanatory text — return the tool result directly.
- Emoji rules: none for official/somber events unless the user explicitly asks.
""",
)
