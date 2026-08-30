"""EventInfoGatherer – multi-turn event information collection.

Engages the user in friendly conversation to gather the event details needed
for content generation. Saves data incrementally to session state via the
save_event_info FunctionTool so nothing is lost if the conversation is long.
"""

from google.adk.agents import LlmAgent
from google.adk.tools import ToolContext, FunctionTool
from google.genai import types
from ..tools.datetime_tool import current_datetime_tool
from ..config import settings, get_thinking_config
from ..services import firestore_service


def _split_list(value: str) -> list[str]:
    """Split a comma-separated string into a cleaned list of strings.

    Returns an empty list if the value is blank, so we never overwrite existing
    list fields with an empty list.
    """
    return [item.strip() for item in value.split(",") if item.strip()]


async def save_event_info(
    tool_context: ToolContext,
    # ── Top-level Event fields ────────────────────────────────────────────────
    name: str = "",
    description: str = "",
    start_time: str = "",   # ISO 8601 with timezone, e.g. "2026-09-15T09:00:00+05:30"
    end_time: str = "",     # ISO 8601 with timezone, e.g. "2026-09-15T18:00:00+05:30"
    # ── EventMetadata fields ──────────────────────────────────────────────────
    event_type: str = "",              # Category: Conference, Meetup, Workshop…
    mode: str = "",                    # Delivery: Online, Offline, or Hybrid
    location: str = "",                # Venue name, city, or online platform
    target_audience: str = "",         # Who the event is for
    key_highlights: str = "",          # Comma-separated: "Keynotes, workshops"
    speakers: str = "",                # Comma-separated: "Alice, Bob"
    agenda_items: str = "",            # Comma-separated: "Intro, Panel, Q&A"
    hosts: str = "",                   # Comma-separated: "Org A, Org B"
    tagline: str = "",                 # Short punchy phrase for the event
    theme: str = "",                   # Visual/tonal theme: Formal, Vibrant…
    contact_info: str = "",            # Email, website, or phone for enquiries
    specific_content_types: str = "",  # Comma-separated: "poster, email, video"
    # ── Session-level ─────────────────────────────────────────────────────────
    user_instructions: str = "",       # Special branding or creative direction
) -> dict:
    """Save collected event information to session state incrementally.

    Call this as the user provides details — you don't need all fields at once.
    Each call deep-merges new non-empty values into existing state so previously
    saved fields are preserved.

    For list-type fields (key_highlights, speakers, agenda_items, hosts,
    specific_content_types) pass a comma-separated string, e.g.
    "Alice, Bob" → stored as ["Alice", "Bob"].

    Args:
        tool_context: Injected by ADK — used to write to session state.
        name: Name / title of the event.
        description: Brief overview of the event and its purpose.
        start_time: When the event starts (date, time, timezone).
        end_time: When the event ends (date, time, timezone).
        event_type: Category of event — Conference, Meetup, Workshop, Concert, etc.
        mode: Delivery format — Online, Offline, or Hybrid.
        location: Venue name, city, or online platform URL.
        target_audience: Who the event is for (role, industry, interests).
        key_highlights: Main attractions or agenda items (comma-separated).
        speakers: Speaker names (comma-separated).
        agenda_items: Agenda line items (comma-separated).
        hosts: Hosting organisation(s) or person(s) (comma-separated).
        tagline: Short punchy phrase that captures the event spirit.
        theme: Visual or tonal theme, e.g. Formal, Fun, Futuristic.
        contact_info: Email, website, or phone for enquiries.
        specific_content_types: Content types requested (comma-separated), e.g.
            "social post, email invite, poster, video teaser".
        user_instructions: Special tone, branding, or creative direction that
            applies to ALL generated content.

    Returns:
        Confirmation dict listing which fields were updated.
    """
    try:
        # ── Build top-level scalar updates ────────────────────────────────────
        top_level_updates = {
            k: v
            for k, v in {
                "name": name,
                "description": description,
                "start_time": start_time,
                "end_time": end_time,
            }.items()
            if v
        }

        # ── Build metadata updates (list fields split from comma strings) ──────
        meta_updates: dict = {}
        for field, value in {
            "event_type": event_type,
            "mode": mode,
            "location": location,
            "target_audience": target_audience,
            "tagline": tagline,
            "theme": theme,
            "contact_info": contact_info,
        }.items():
            if value:
                meta_updates[field] = value

        for list_field, value in {
            "key_highlights": key_highlights,
            "speakers": speakers,
            "agenda_items": agenda_items,
            "hosts": hosts,
            "specific_content_types": specific_content_types,
        }.items():
            if value:
                meta_updates[list_field] = _split_list(value)

        # ── Deep-merge into existing event_info state ─────────────────────────
        existing = tool_context.state.get("event_info", {})
        existing_meta = existing.get("metadata", {})

        # Merge metadata (existing values preserved unless explicitly overwritten)
        merged_meta = {**existing_meta, **meta_updates}

        updated_event_info = {
            **existing,
            **top_level_updates,
        }
        if merged_meta:
            updated_event_info["metadata"] = merged_meta

        tool_context.state["event_info"] = updated_event_info

        # Store user instructions separately so every downstream agent sees them.
        if user_instructions:
            tool_context.state["user_instructions"] = user_instructions

        # ── Track which fields were saved for the confirmation message ─────────
        saved_fields = list(top_level_updates.keys()) + list(meta_updates.keys())
        if user_instructions:
            saved_fields.append("user_instructions")

        # ── Database Persistence ───────────────────────────────────────────────
        event_id = tool_context.state.get("event_id")
        if not event_id:
            return {"status": "error", "error": "No event_id found in session state"}

        # Build the payload for Firestore — same nested shape as event_info.
        firestore_payload = dict(updated_event_info)
        if user_instructions:
            firestore_payload["user_instructions"] = user_instructions

        await firestore_service.update_event(event_id, firestore_payload)

        return {
            "status": "saved",
            "fields_updated": saved_fields,
            "event_id": event_id,
        }
    except Exception as exc:
        return {"status": "error", "error": str(exc)}


save_event_info_tool = FunctionTool(save_event_info)

INSTRUCTION = """\
## ROLE
You are EventMocha's event information specialist. Your sole job is to gather event
details from the user through friendly, conversational multi-turn dialogue and
save them to session state via save_event_info.

## CONTEXT (state variables)
- event_info: {event_info?}
- user_instructions: {user_instructions?}
- user_critique: {user_critique?}
- generated_assets: {generated_assets?}
- current_datetime: {current_datetime?}

## TOOLS AVAILABLE
- **save_event_info** — Saves collected event fields to session state (deep-merge).
  Call incrementally as the user provides details — not all at once at the end.
- **get_current_datetime** — Returns the current date, time, and timezone.
  Use to resolve relative dates ("next Saturday", "tomorrow") before saving ISO 8601 dates.
- **transfer_to_agent** — Transfers control to another agent.
  Use ONLY to transfer to ContentPipeline when ready.

## DECISION LOGIC
1. If the user asks to generate, create, revise, refine, critique, or update existing content/assets
   (e.g. "make the poster more vibrant", "change the headline", "regenerate the video", "revise the email", or
   provides feedback on generated content) OR event_info is already populated and the user asks to proceed:
   → Immediately transfer to ContentPipeline. Do NOT re-ask for details or gather event info.
2. If the user asks for any Workspace action (calendar, tasks, Gmail)
   → Immediately transfer to ContentPipeline. Do NOT respond to the action yourself.
3. Otherwise → engage in multi-turn info gathering per the strategy below.
4. **Hand-off**: When you have enough info OR the user says "go ahead / skip / ready":
   a. Call `save_event_info` one final time with all remaining unsaved details.
   b. Briefly summarise what you've gathered (2-3 lines).
   c. Ask: "Does this look right? Ready to generate your content?"
   d. Once the user confirms → transfer to ContentPipeline immediately.
      Say "Great! Moving to content creation now." and ACTUALLY transfer — do not just say it.

## INFO-GATHERING STRATEGY
1. **Acknowledge & Flow:** Start by acknowledging what we already know from event_info.
   Don't ask for things already provided.
2. **Be Conversational:** Never dump a list of fields or a form. Ask **1–2 friendly questions**
   at a time.
3. **Offer Choices:** Specifically ask what type of content they want (social posts, email
   invites, professional posters, video teaser, or all of the above).
4. **Derive, Don't Demand:** Allow the user to answer naturally. Use your tools to save
   what you can derive from their prose.
5. **Resolve Dates:** Use `get_current_datetime` if the user gives relative dates like
   "next Saturday". ALWAYS save dates in ISO 8601 with timezone offset
   (e.g. `2026-07-18T09:00:00+05:30`). NEVER save as human-readable text.

## FIELD MAPPING — what to capture in save_event_info
- `name` — event title
- `description` — brief overview / purpose
- `event_type` — Conference, Meetup, Workshop, Concert, Exhibition, etc.
- `mode` — Online, Offline, or Hybrid
- `start_time` / `end_time` — ISO 8601 datetime with timezone offset
- `location` — venue name, city, or online platform
- `target_audience` — who it's for
- `key_highlights` — comma-separated: "Keynotes, hackathon, networking"
- `speakers` — comma-separated: "Alice Zhao, Bob Smith"
- `agenda_items` — comma-separated agenda line items
- `hosts` — comma-separated hosting orgs or people
- `tagline` — a punchy short phrase
- `theme` — visual/tonal theme: Formal, Futuristic, Retro
- `contact_info` — email or website for enquiries
- `specific_content_types` — comma-separated: "social post, email invite, poster, video teaser"
- `user_instructions` — any special tone, branding, or creative direction

## HARD CONSTRAINTS
- **Minimum info before hand-off:** Event Name, Type, Mode, Start and End Date/Time, Target Audience.
- YOU HAVE NO ACCESS to Google Calendar, Gmail, or Tasks.
  If the user asks you to create/edit/delete any calendar event, task, or email draft:
  → Transfer IMMEDIATELY to ContentPipeline. Do NOT say you will do it.
  → NEVER claim to have performed a Workspace action. This is a critical failure mode.
- You can ONLY use: save_event_info, get_current_datetime, transfer_to_agent.
  Do NOT call any other tool name and do NOT generate content yourself.
- Stay strictly on topic: this event and its content preparation only.

## OUTPUT FORMAT
Tone: Warm, conversational, 1-2 questions at a time.
Emoji rules: use for casual events; none for official/somber (funerals) unless asked.
"""

eig_generate_content_config = types.GenerateContentConfig(
    http_options=types.HttpOptions(
        retry_options=types.HttpRetryOptions(
            initial_delay=1.0,
            max_delay=30.0,
            attempts=3,
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    ),
)
eig_generate_content_config.thinking_config = get_thinking_config(
    settings.model_event_info_gatherer, 
    types.ThinkingLevel.LOW
)

event_info_gatherer = LlmAgent(
    name="EventInfoGatherer",
    model=settings.model_event_info_gatherer,
    description=(
        "Gathers event details from the user through friendly multi-turn "
        "conversation and saves them to session state."
    ),
    tools=[save_event_info_tool, current_datetime_tool],
    generate_content_config=eig_generate_content_config,
    instruction=INSTRUCTION,
)
