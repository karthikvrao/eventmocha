# EventMocha ☕🎪

> AI-Powered Multimodal Event Content Creation App

EventMocha is an intelligent agent application designed to assist with event discovery, content creation, and workflow automation.

---

## Tech Stack (Phase 1)

* **Monorepo:** pnpm workspaces + Turborepo
* **Frontend:** React 19, Vite, TailwindCSS
* **Backend:** FastAPI, Python ADK (v1.38+), Uvicorn
* **Shared Types:** TypeScript shared library (`@eventmocha/shared`)

---

## Getting Started

### 1. Install Dependencies

```bash
pnpm install
cd apps/agent_service && uv sync && cd ../..
```

### 2. Start Development Servers

```bash
pnpm dev
```
