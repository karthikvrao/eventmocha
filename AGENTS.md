# AGENTS.md: EventMocha Agent Guidelines

> Architectural specification, agent taxonomy, and development guidelines for EventMocha.

## 1. Overview

EventMocha is an intelligent multi-agent platform for event ideation, marketing asset creation (posters, social posts, emails, cinematic video teasers), targeted revision workflows with version lineage tracking, and Google Workspace scheduling automation (Google Calendar, Tasks, Gmail).

---

## 2. Tech Stack

* **Monorepo:** `pnpm` workspaces + `Turborepo` task pipeline.
* **Frontend:** React 19 (Vite), TanStack Query, TailwindCSS, Web Audio API (AudioWorklet).
* **Agent Service:** Python FastAPI + Google ADK + Gemini models. Handles Firebase Auth, WebSockets (text and bidirectional live voice), session persistence (Vertex AI Agent Engine / Firestore), and Cloud Storage media management.
* **Integrations:** FastMCP (Google Workspace: Calendar, Tasks, Gmail), Google Search Grounding.
* **Storage & DB:** Cloud Firestore (session indices, event records, media metadata), Google Cloud Storage (multimodal assets).
* **AI Models:** Gemini 3.5 Flash, Gemini 2.5 Flash (Live Voice API), Imagen, Veo.

---

## 3. Multi-Agent Architecture

```
Orchestrator / VoiceOrchestrator (LlmAgent, root)
├── EventInfoGatherer          (LlmAgent) — friendly multi-turn discovery, captures event details into session state
└── ContentPipeline            (SequentialAgent: ContentGenerationManager → ResponseFormatter)
    └── ContentGenerationManager (LlmAgent) — decides pipeline, drives content generation & Workspace actions
        ├── AgentTool: ResearchAndPlanner       (LlmAgent + BuiltInPlanner + google_search)
        ├── AgentTool: MultimodalContentCreator (LlmAgent + after_model_callback → Imagen)
        ├── AgentTool: VideoGenerator           (LlmAgent + after_model_callback → Veo)
        ├── AgentTool: ProductivityCreator      (LlmAgent)
        ├── McpToolset: WorkspaceMCP Client     (FastMCP — Google Calendar, Tasks, Gmail)
        └── Tool: stage_revision_targets        (FunctionTool)
```

| Agent | Type | Role |
|---|---|---|
| `Orchestrator` / `VoiceOrchestrator` | `LlmAgent` | Root agent — greets users, routes to sub-agents via text or live voice streaming |
| `EventInfoGatherer` | `LlmAgent` | Multi-turn discovery dialogue, saves `event_info` to session state incrementally |
| `ContentGenerationManager` | `LlmAgent` | Orchestrates research, media generation, targeted revisions, and Workspace MCP execution |
| `ResearchAndPlanner` | `LlmAgent` + `BuiltInPlanner` | Real-time Google Search grounding + structured visual and copy blueprints |
| `MultimodalContentCreator` | `LlmAgent` | Rich HTML copy generation, Imagen visual posters, email invites, and image reuse (`[REUSE_IMAGE]`) |
| `VideoGenerator` | `LlmAgent` | Rich video teaser copy generation, Veo cinematic clips, and video reuse (`[REUSE_VIDEO]`) |
| `ProductivityContentCreator` | `LlmAgent` | Generates structured data for calendar events and task items |
| `ResponseFormatter` | `LlmAgent` | Formats final assembled payload into structured `FinalResponse` for the client |

### Key ADK Patterns
- **LLM-Driven Delegation**: Orchestrator delegates via `sub_agents` to `EventInfoGatherer` or `ContentPipeline`.
- **Sequential Pipeline**: `ContentPipeline` runs `ContentGenerationManager` followed by `ResponseFormatter` for schema enforcement.
- **Concurrent Fan-Out**: `ContentGenerationManager` invokes specialist `AgentTool` instances concurrently.
- **Symmetrical Callback Media Generation**: `MultimodalContentCreator` and `VideoGenerator` use `after_model_callback` to generate media (Imagen/Veo) or reuse existing assets (`[REUSE_IMAGE]`, `[REUSE_VIDEO]`), keeping session state lightweight.
- **Version Lineage Tracking**: Assets track `root_asset_id`, `parent_asset_id`, and incremental `version` numbers (`v1`, `v2`, `v3`...) stored in Firestore and hydrated into a flat session registry `state["generated_assets"]`.
- **Incremental State Writes**: `ToolContext` enables continuous state updates across turns.

### Shared Session State Keys

| Key | Written by | Read by | Purpose |
|---|---|---|---|
| `event_info` | `EventInfoGatherer` | All downstream agents | Core event details (name, type, mode, start/end dates, location, audience) |
| `user_instructions` | `EventInfoGatherer`, WebSocket payload | All downstream agents | Global styling and tone instructions |
| `user_critique` | `stage_revision_targets`, WebSocket payload | `ResearchAndPlanner`, `MultimodalContentCreator`, `VideoGenerator` | Specific revision notes and feedback |
| `revision_targets` | `stage_revision_targets`, WebSocket payload | `ResearchAndPlanner`, `MultimodalContentCreator`, `VideoGenerator` | Staged predecessor assets targeted for revision |
| `generated_assets` | `hydrate_generated_assets` (via callback/tools) | All agents, `chat.py`, `voice_chat.py` | Flat dictionary of active assets and version histories |
| `research_and_plan` | `ResearchAndPlanner` | `MultimodalContentCreator`, `VideoGenerator` | Detailed visual prompts, aspect ratios, and copy guidelines |
| `workspace_consent` | Middleware / Session state | `ContentGenerationManager`, `WorkspaceMcpToolset` | Google Workspace consent status for MCP tool execution |

---

## 4. Directory Structure

```text
eventmocha/
├── apps/
│   ├── web/                         # React 19 + Vite + TanStack Query frontend
│   └── agent_service/               # Python FastAPI + Google ADK agent service
│       ├── app/                     # ADK-discoverable package (adk web)
│       │   ├── __init__.py
│       │   ├── agent.py             # root_agent definition; loads .env
│       │   ├── .env                 # Environment variables (inside package per ADK docs)
│       │   ├── agents/              # LlmAgent definitions
│       │   │   ├── orchestrator.py
│       │   │   ├── event_info_gatherer.py
│       │   │   ├── content_generation_manager.py
│       │   │   ├── research_and_planner.py
│       │   │   ├── multimodal_content_creator.py
│       │   │   ├── video_generator.py
│       │   │   ├── productivity_content_creator.py
│       │   │   ├── response_formatter.py
│       │   │   ├── content_pipeline.py
│       │   │   └── models.py        # Pydantic schemas & response contracts
│       │   ├── tools/               # FastMCP, datetime, video, and revision tools
│       │   └── services/            # Firestore, GCS, and session services
│       ├── api/                     # FastAPI REST & WebSocket endpoints (chat, voice_chat, media)
│       ├── main.py                  # FastAPI server application
│       ├── package.json             # Turborepo scripts integration
│       └── pyproject.toml           # uv Python project configuration
├── infra/
│   └── workspace-mcp/               # Google Workspace FastMCP server
├── packages/
│   └── shared/                      # Shared TypeScript schemas and utilities
├── docs/                            # Architecture and deployment guides
├── pnpm-workspace.yaml
├── turbo.json
└── AGENTS.md
```

---

## 5. Rules for Coding Agents

* **ADK Tools:** Use Google-style docstrings. Every tool must have a clear description, parameter docstrings, and explicit type annotations.
* **Authentication:** Firebase ID token verified in FastAPI middleware. `adk web` has no auth (local dev only).
* **Image & Media Handling:** User-uploaded images resized to ≤1024px wide before passing to agents (Pillow in `api/media.py`) to minimize token overhead.
* **Symmetrical Media Pipelines:** Both `MultimodalContentCreator` and `VideoGenerator` produce rich HTML copy and placeholders, with media generated or reused in `after_model_callback`.
* **Copy Preservation on Revisions:** When only visual revisions are requested, text copy (headlines, body, hashtags) is preserved intact. When only text revisions are requested, `[REUSE_IMAGE]` / `[REUSE_VIDEO]` tags preserve media without re-rendering.
* **Error Handling:** All agents and tools must use `try/except` blocks and return graceful error structures. Unhandled exceptions are prohibited.
* **Grounding:** `ResearchAndPlanner` uses `google_search` via `BuiltInPlanner` for search grounding.
* **State Keys:** Use strictly defined keys (`event_info`, `user_instructions`, `user_critique`, `revision_targets`, `generated_assets`, `research_and_plan`).
* **ContentToolResult Schema:** All content AgentTools return `{"status", "data", "metadata", "media_assets"}` so `ContentGenerationManager` can compose a unified final payload.
* **Local Development:**
    ```bash
    cd apps/agent_service
    adk web        # → http://localhost:8000, select "app"
    adk run app    # Terminal chat mode
    ```
* **Git Commits:** Use conventional commits (`feat:`, `fix:`, `chore:`, `docs:`). Do not commit code unless requested.
* **MCP Servers:** Use proactively:
    - **`context7`**: Library and framework documentation.
    - **`adk-docs-mcp`**: Google ADK documentation.
    - **`cloudrun`**: Cloud Run service management.
    - **`StitchMCP`**: UI/UX design and screen generation.

---

## 6. Deployment Strategy

* **Compute:** Deploy `agent_service`, `web`, and `workspace-mcp` to **Google Cloud Run**.
* **Sessions:** Vertex AI Agent Engine via `VertexAiSessionService` (`SESSION_SERVICE=vertexai`).
* **Security:** Firebase Auth for user authentication; Google Cloud IAM Service Account for GCP resource access; AES-GCM encryption for Google Workspace OAuth tokens.
* **CI/CD:** Automated workflows in `.github/workflows/`.
