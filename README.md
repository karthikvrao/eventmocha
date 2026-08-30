# EventMocha ☕🎪

> AI-Powered Multimodal Event Planning & Content Generation Assistant

EventMocha is an intelligent multi-agent platform designed to streamline end-to-end event planning, marketing asset creation, and workflow automation. Powered by **Google ADK**, **Gemini 2.5 / 3.5 Flash**, **Imagen**, **Veo**, and **Google Workspace MCP**, EventMocha transforms high-level event concepts into complete, production-ready promotional campaigns and scheduled calendar workflows in real time.

---

## System Architecture

EventMocha uses a modular multi-agent architecture built on the Google Agent Development Kit (ADK):

```
Orchestrator / VoiceOrchestrator (Root Agent)
├── EventInfoGatherer          → Friendly multi-turn discovery, captures event details into session state
└── ContentPipeline            → Sequential pipeline (ContentGenerationManager & ResponseFormatter)
    └── ContentGenerationManager → Coordinates creative synthesis and workspace execution
        ├── ResearchAndPlanner       → Real-time Google Search grounding & strategic content blueprints
        ├── MultimodalContentCreator → Interleaved rich HTML copy, social posts, posters, and email invites
        ├── VideoGenerator           → Cinematic HD event teaser videos rendered via Veo
        ├── ProductivityCreator      → Structured productivity payloads for schedule and task items
        └── WorkspaceMCP Client      → Executes Google Calendar, Tasks, and Gmail actions via Model Context Protocol
```

For complete architectural diagrams, audio streaming pipelines, and state persistence flows, see the [Architecture Documentation](docs/ARCHITECTURE.md).

---

## Key Features & Capabilities

### 🎙️ Bidirectional Live Voice Interaction
- **Low-Latency Audio Streaming**: Powered by the Gemini Live API with native bidirectional WebSockets.
- **Custom AudioWorklet Pipeline**: Captures 16kHz microphone audio and streams back 24kHz synthesized agent responses with real-time waveform visualization.
- **Dynamic Live Transcripts**: Real-time transcription bubbles that update as either the user or assistant speaks.
- **Multimodal Voice Controls**: Allows users to speak instructions while simultaneously typing, attaching images, or inspecting generated visual cards.

### 🎨 Multimodal Marketing Content Creation
- **Comprehensive Promotional Assets**: Generates styled HTML copy for social media posts (Instagram, WhatsApp, LinkedIn), email invitations, promotional banners, and high-impact event posters.
- **Native Image Generation**: Generates contextual, thematic marketing visuals and high-resolution posters using Google GenAI / Imagen.
- **Cinematic Video Teasers**: Renders short, high-definition promotional teaser videos with custom aspect ratios via Google Veo.

### 🔄 Multi-Version Lineage & Interactive Revision Loop
- **Targeted Visual & Copy Revisions**: Users can select any generated asset or specify natural-language critiques to refine copy, adjust visual styling, or regenerate assets.
- **Visual Reference Conditioning**: Incorporates previous asset versions as reference context to ensure consistent layout, branding, and characters across visual revisions.
- **Copy & Asset Preservation**: Intelligently updates copy while preserving approved visual assets, or updates imagery while keeping approved headlines and text intact.
- **Version History Timeline**: Every asset maintains a full version history (`v1`, `v2`, `v3`...), allowing users to compare iterations and switch between historical versions in the UI.

### 📅 Google Workspace Automation via MCP
- **Model Context Protocol (MCP) Integration**: Connects with Google Workspace through a dedicated, stateless MCP service.
- **Automated Scheduling & Tasks**: Creates Google Calendar events with start/end times and descriptions, adds actionable items to Google Tasks, and drafts ready-to-send emails in Gmail.
- **Secure OAuth 2.1 Access**: Protects user credentials with AES-GCM token encryption and permission checks.

### 🧠 Grounded Research & Strategic Planning
- **Live Search Grounding**: Leverages Google Search to research venue locations, current trends, and relevant topics for upcoming events.
- **Dynamic Reasoning**: Uses configurable Gemini thinking budgets to reason through audience targeting, event themes, and multi-channel marketing strategies before generating content.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend Web App** | React 19, Vite, TanStack Query, TailwindCSS, Web Audio API (AudioWorklet), Lucide Icons |
| **Agent Service Backend** | Python 3.11+, FastAPI, Google ADK, WebSockets, Uvicorn |
| **AI & Media Models** | Gemini 3.5 Flash, Gemini 2.5 Flash (Live Voice API), Imagen, Veo |
| **Integrations & MCP** | FastMCP (Google Workspace: Calendar, Tasks, Gmail), Google Search Grounding |
| **Storage & Database** | Cloud Firestore (native mode for sessions and asset lineage), Google Cloud Storage (media storage) |
| **Identity & Sessions** | Firebase Authentication, Vertex AI Agent Engine (`VertexAiSessionService`) |
| **Monorepo Tooling** | pnpm Workspaces, Turborepo |

---

## Prerequisites

- **Node.js** ≥ 20
- **pnpm** ≥ 10 (enable via `corepack enable`)
- **Python** ≥ 3.11 with [uv](https://docs.astral.sh/uv/) package manager
- **Docker** (for running the Google Workspace MCP server locally)
- **Google Cloud / Gemini Credentials**:
  - Google Cloud Project with Vertex AI API, Firestore (native mode), and Cloud Storage enabled, **OR** a Google AI Studio Gemini API Key (for local development)
  - Google Cloud Region (e.g., `us-central1`)
- **Firebase Project**:
  - Firebase Authentication (Email/Password or Google Sign-In)
  - Firestore Database & Cloud Storage bucket
- **Google Cloud OAuth 2.0 Client**:
  - OAuth Client ID and Client Secret configured with redirect URIs for Google Workspace (Calendar, Tasks, Gmail)

---

## Getting Started

### 1. Clone the Repository & Install Dependencies

```bash
git clone https://github.com/karthikvrao/eventmocha.git
cd eventmocha

# Install monorepo Node.js dependencies
pnpm install

# Install backend Python dependencies
cd apps/agent_service && uv sync && cd ../..
```

### 2. Configure Environment Variables

#### Web Frontend (`apps/web/.env`)
```bash
cp apps/web/.env.example apps/web/.env
```
Key variables:
- `VITE_API_URL`: Backend URL (e.g. `http://localhost:8000`)
- `VITE_FIREBASE_*`: Firebase Client Configuration (API key, project ID, auth domain, storage bucket)

Refer to .env.example for full list of environment variables.

#### Agent Service (`apps/agent_service/app/.env`)
```bash
cp apps/agent_service/app/.env.example apps/agent_service/app/.env
```
Key variables:
- `GOOGLE_GENAI_USE_VERTEXAI`: `TRUE` for Google Cloud Vertex AI, `FALSE` for AI Studio
- `GOOGLE_API_KEY`: Google AI Studio API Key (if using AI Studio locally)
- `GOOGLE_CLOUD_PROJECT` & `GOOGLE_CLOUD_LOCATION`: GCP project ID and region (e.g. `us-central1`)
- `GCS_BUCKET_NAME`: Cloud Storage bucket for generated media assets
- `WORKSPACE_MCP_URL`: URL of the Google Workspace MCP server (e.g. `http://localhost:8080/mcp`)
- `TOKEN_ENCRYPTION_KEY`: 32-byte key for encrypting user tokens at rest
- `GOOGLE_OAUTH_CLIENT_ID` & `GOOGLE_OAUTH_CLIENT_SECRET`: OAuth credentials

Refer to .env.example for full list of environment variables.
---

### 3. Running Locally

#### Step A: Run Google Workspace MCP Server (Docker)
```bash
# 1. Build the Workspace MCP Docker image
docker build -t workspace-mcp infra/workspace-mcp

# 2. Run the container locally on port 8080
docker run -p 8080:8080 \
  -e GOOGLE_OAUTH_CLIENT_ID=<GOOGLE_OAUTH_CLIENT_ID> \
  -e GOOGLE_OAUTH_CLIENT_SECRET=<GOOGLE_OAUTH_CLIENT_SECRET> \
  workspace-mcp
```

#### Step B: Start Frontend & Agent Service
```bash
# Start frontend and backend dev servers concurrently via Turborepo
pnpm dev

# Or start services individually:

# Frontend Web Client (port 5173)
cd apps/web && pnpm dev

# Agent Service (FastAPI server on port 8000)
cd apps/agent_service && pnpm start

# Agent Service ADK Dev Web UI (interactive agent inspector)
cd apps/agent_service && pnpm dev
```

---

## Documentation & Deployment

- 📐 **System Architecture**: Detailed data flows, agent hierarchy, and WebSocket protocol definitions are available in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- 🚀 **Configuration & Cloud Deployment**: Full infrastructure provisioning, IAM roles, service accounts, and Google Cloud Run deployment procedures are documented in [docs/CONFIG_AND_DEPLOYMENT_GUIDE.md](docs/CONFIG_AND_DEPLOYMENT_GUIDE.md).

---

## Repository Structure

```text
eventmocha/
├── apps/
│   ├── web/                        # React + Vite frontend application
│   └── agent_service/              # Python FastAPI + Google ADK agent service
│       ├── app/                    # ADK agent definitions & tools
│       │   ├── agents/             # Specialist agent implementations
│       │   ├── tools/              # Workspace, video, and datetime tools
│       │   └── services/           # Firestore and Cloud Storage integrations
│       ├── api/                    # REST and WebSocket route handlers
│       └── main.py                 # FastAPI application entry point
├── infra/
│   └── workspace-mcp/              # Google Workspace FastMCP server
├── packages/
│   └── shared/                     # Shared TypeScript schemas and utilities
├── docs/                           # Architecture and deployment guides
├── turbo.json                      # Turborepo task pipeline
└── pnpm-workspace.yaml             # Workspace package configuration
```

---

## License

All rights reserved.
