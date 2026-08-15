# AGENTS.md: EventMocha Agent Guidelines

> Architectural specification and coding guidelines for EventMocha.

## 1. Overview

EventMocha uses Google ADK and Gemini models to provide an interactive event planning and content generation assistant.

## 2. Core Structure

```
Orchestrator (LlmAgent, root)
```

## 3. Tech Stack

* **Monorepo:** `pnpm` workspaces + `Turborepo`
* **Frontend:** React (Vite) + TailwindCSS
* **Agent Service:** Python FastAPI + Google ADK (v1.38+)
* **Models:** Gemini 2.5 / 3.x Flash series
