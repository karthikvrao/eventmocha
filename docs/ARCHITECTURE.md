# EventMocha System Architecture

```mermaid
graph TD
    subgraph Client ["Client Layer (React / Vite Web App)"]
        User(["User / Browser"])
        Frontend["React UI & State"]
        AudioWorklet["Capture (16kHz) & Playback (24kHz) AudioWorklets"]
    end

    subgraph Auth ["Authentication"]
        FirebaseAuth["Firebase Auth"]
    end

    subgraph Backend ["Agent Service Backend (Python / FastAPI)"]
        API["FastAPI App (REST & Text WebSocket)"]
        AudioWS["FastAPI BIDI Audio WebSocket"]
        ADK["Google ADK Runner"]
        StorageSvc["Storage Service (GCS)"]
        DB_Svc["Firestore Service"]
        
        subgraph Agents ["Multi-Agent System (ADK)"]
            Orchestrator["Orchestrator / VoiceOrchestrator (Root Agent)"]
            InfoGatherer["EventInfoGatherer"]
            ContentPipeline["ContentPipeline: ContentGenerationManager & ResponseFormatter"]
            SubAgents["ResearchAndPlanner / MultimodalCreator / ProductivityContentCreator / VideoGen / MCP Client"]
        end
    end

    subgraph MCP ["Google Workspace Integration"]
        WorkspaceMCP["workspace-mcp (Cloud Run / Stateless OAuth 2.1)"]
    end

    subgraph Cloud ["Google Cloud Services"]
        Firestore[("Firestore (Meta & Sessions)")]
        GCS[("GCS (Media Assets)")]
        Gemini["Gemini 3.x Flash & Gemini 2.5 Flash Live API Veo"]
    end

    %% Connections
    User -->|Interacts| Frontend
    Frontend -->|Login / Token| FirebaseAuth
    Frontend <-->|REST / Text WS| API
    Frontend -->|BIDI Audio WS| AudioWS
    AudioWorklet <-->|PCM Streams| AudioWS
    
    API --> ADK
    AudioWS --> ADK
    ADK --> Orchestrator
    Orchestrator --> InfoGatherer
    Orchestrator --> ContentPipeline
    ContentPipeline --> |Tools | SubAgents
    
    SubAgents -->|Grounding / Multimodal Image / Video Gen| Gemini
    SubAgents -->|Calendar / Tasks / Gmail| WorkspaceMCP
    SubAgents -->|Upload Media| StorageSvc
    StorageSvc --> GCS
    DB_Svc --> Firestore
```
