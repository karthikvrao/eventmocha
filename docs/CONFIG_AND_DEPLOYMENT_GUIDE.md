# EventMocha: Complete Configuration & Deployment Guide

A comprehensive, end-to-end guide and checklist detailing all infrastructure, cloud resources, IAM permissions, environment variables, and dependencies required for local development, automated testing, and production deployment.

---

## Table of Contents
1. [Architecture & Topology](#1-architecture--topology)
2. [Google Cloud & Firebase Project Setup](#2-google-cloud--firebase-project-setup)
3. [Required Google Cloud APIs](#3-required-google-cloud-apis)
4. [Authentication & OAuth Configuration](#4-authentication--oauth-configuration)
5. [Storage & Vertex AI Agent Engine](#5-storage--vertex-ai-agent-engine)
6. [IAM Service Accounts & Roles](#6-iam-service-accounts--roles)
7. [Environment Variables Matrix](#7-environment-variables-matrix)
8. [Google Workspace MCP Setup & Networking](#8-google-workspace-mcp-setup--networking)
9. [GitHub Actions CI/CD Secrets](#9-github-actions-cicd-secrets)
10. [Deployment to Google Cloud](#10-deployment-to-google-cloud)
11. [Step-by-Step Verification & Testing](#10-step-by-step-verification--testing)

---

## 1. Architecture & Topology

EventMocha uses a unified Google Cloud / Firebase project architecture to simplify service boundaries and IAM access:

```mermaid
flowchart TB
    subgraph Client ["Frontend Layer"]
        Web["React + Vite Client\n(Firebase Hosting)"]
    end

    subgraph GCP ["Google Cloud Project"]
        subgraph Backend ["Compute Layer (Cloud Run)"]
        AgentService["Agent Service (FastAPI + ADK)\nCloud Run Service"]
        WorkspaceMCP["Workspace MCP Service (FastMCP)\nCloud Run Service"]
        end

        subgraph Storage ["State & Storage Layer"]
        Firestore["Firestore Database\n(Native Mode - Sessions & Metadata)"]
        GCS["Cloud Storage / Firebase Storage Bucket\n(Media Assets, Posters, Videos)"]
        AgentEngine["Vertex AI Agent Engine\n(Stateful Multi-Agent Sessions)"]
        end

        subgraph AI ["Google GenAI Models"]
        Gemini["Gemini 2.5 Flash / Flash-Image\nVertex AI / Google GenAI SDK"]
        Veo["Veo 2.0 (Video Generation)\nVertex AI / Google GenAI"]
        end
    end

    Web -->|HTTPS REST / WSS WebSocket| AgentService
    AgentService -->|Streamable HTTP / MCP with User Bearer Token| WorkspaceMCP
    AgentService -->|Read / Write| Firestore
    AgentService -->|Upload / Signed URLs| GCS
    AgentService -->|Session Persistence| AgentEngine
    AgentService -->|Inference| Gemini
    AgentService -->|Video Gen| Veo
```

---

## 2. Google Cloud & Firebase Project Setup

### 2.1 Create Unified Project
> [!TIP]
> Use the **same Google Cloud Project** for both Firebase and GCP services. This automatically unifies authentication, IAM, and resource billing under a single project ID.

1. Go to [Firebase Console](https://console.firebase.google.com/) and click **Add project**.
2. Enter your project name (e.g. `eventmocha-prod` or `eventmocha-[ID]`).
3. Enable or disable Google Analytics as preferred and create the project.
4. Note down your **`PROJECT_ID`** (e.g. `eventmocha-489310`).

### 2.2 Initialize Firebase Web App & Hosting
1. In Firebase Console > **Project Overview** > Click the **Web** icon (`</>`) to register a web app.
2. Name it `eventmocha-web`.
3. Check **Also set up Firebase Hosting for this app**.
4. Register the app and copy the `firebaseConfig` credentials for your `apps/web/.env`.

#### Enabling Firebase Hosting Separately (if skipped during registration):
If you did not check the hosting box during initial app registration:
1. In Firebase Console, navigate to the left sidebar > **Build** > **Hosting**.
2. Click **Get Started**.
3. Follow the quick prompt (clicking **Next** through the setup steps) to activate the default Hosting site (`<project-id>.web.app`).

### 2.3 Create Firestore Database
1. In Firebase Console > **Build** > **Firestore Database**.
2. Click **Create database**.
3. Choose **Native mode** (mandatory for real-time and session storage).
4. Select your primary region (e.g. `us-central1` or `asia-south1`).
5. Choose **Start in production mode** (or **Start in test mode** for initial rapid testing).

---

## 3. Required Google Cloud APIs

Enable the following APIs in your Google Cloud project via Cloud Shell or the Web Console.

### Option A: Enable via Google Cloud Shell / CLI
```bash
# Set your active project ID
PROJECT_ID="your-project-id"
gcloud config set project $PROJECT_ID

# Enable all required APIs in one command
gcloud services enable \
  run.googleapis.com \
  aiplatform.googleapis.com \
  firestore.googleapis.com \
  storage.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  firebase.googleapis.com \
  firebasehosting.googleapis.com \
  gmail.googleapis.com \
  calendar-json.googleapis.com \
  tasks.googleapis.com \
  identitytoolkit.googleapis.com
```

### Option B: Enable via GCP Console Links
| Service | Purpose | Direct Console Link |
| :--- | :--- | :--- |
| **Cloud Run API** | Backend & MCP container hosting | [Enable Cloud Run](https://console.cloud.google.com/apis/library/run.googleapis.com) |
| **Vertex AI API** | Gemini models & Agent Engine | [Enable Vertex AI](https://console.cloud.google.com/apis/library/aiplatform.googleapis.com) |
| **Cloud Firestore API** | Event metadata & session index | [Enable Firestore](https://console.cloud.google.com/apis/library/firestore.googleapis.com) |
| **Cloud Storage API** | Generated media storage & delivery | [Enable Storage](https://console.cloud.google.com/apis/library/storage.googleapis.com) |
| **Cloud Build API** | Container builds from source | [Enable Cloud Build](https://console.cloud.google.com/apis/library/cloudbuild.googleapis.com) |
| **Artifact Registry API** | Docker image storage | [Enable Artifact Registry](https://console.cloud.google.com/apis/library/artifactregistry.googleapis.com) |
| **Firebase Management API** | Firebase Auth & Hosting bridge | [Enable Firebase API](https://console.cloud.google.com/apis/library/firebase.googleapis.com) |
| **Google Calendar API** | Workspace event creation | [Enable Calendar](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) |
| **Gmail API** | Workspace email draft creation | [Enable Gmail](https://console.cloud.google.com/apis/library/gmail.googleapis.com) |
| **Google Tasks API** | Workspace task & reminder creation | [Enable Tasks](https://console.cloud.google.com/apis/library/tasks.googleapis.com) |

---

## 4. Authentication & OAuth Configuration

### 4.1 Firebase Authentication
1. In Firebase Console > **Build** > **Authentication** > Click **Get Started**.
2. Under **Sign-in method**, enable:
   - [x] **Email/Password**
   - [x] **Google** (Configure support email and project public-facing name).

### 4.2 Google Cloud OAuth 2.0 (For Workspace Tools)
To allow the agent to create Calendar events, Gmail drafts, and Google Tasks on behalf of the user:

1. In GCP Console, go to **APIs & Services** > **OAuth consent screen**.
2. Select User Type: **External** > Click **Create**.
3. Fill in:
   - **App name**: `EventMocha`
   - **User support email**: Your email
   - **Developer contact info**: Your email
4. Under **Scopes**, click **Add or Remove Scopes** and add:
   - `openid`
   - `https://www.googleapis.com/auth/userinfo.email`
   - `https://www.googleapis.com/auth/userinfo.profile`
   - `https://www.googleapis.com/auth/calendar`
   - `https://www.googleapis.com/auth/gmail.compose`
   - `https://www.googleapis.com/auth/tasks`
5. Under **Test users**, add your own Google email address (while in Testing mode).
6. Go to **APIs & Services** > **Credentials** > Click **Create Credentials** > **OAuth client ID**.
7. Application type: **Web application**.
8. Name: `EventMocha Web & MCP OAuth Client`.
9. Add **Authorized JavaScript origins**:
   - `http://localhost:5173` (Vite dev server)
   - `http://localhost:8000` (Local API server)
   - `https://<your-project-id>.web.app` (Firebase Hosting domain)
   - `https://<your-project-id>.firebaseapp.com` (Firebase default domain)
10. Add **Authorized redirect URIs**:
    - `http://localhost:8000/api/auth/workspace/callback` (Local backend callback)
    - `https://<your-cloud-run-backend-url>/api/auth/workspace/callback` (Production backend callback)
11. Click **Create** and copy the **Client ID** and **Client Secret**.

---

## 5. Storage & Vertex AI Agent Engine

### 5.1 Cloud Storage vs Firebase Storage
> [!NOTE]
> **Firebase Storage is Google Cloud Storage under the hood.**
> - If you initialize Storage in the **Firebase Console**, it creates a default GCS bucket named `<project-id>.firebasestorage.app` (or `<project-id>.appspot.com`).
> - If you create a bucket directly in **Google Cloud Storage Console** (e.g. `eventmocha-media-[PROJECT_ID]`), you can manage it from GCP Cloud Storage, or link it in the Firebase Console via **Firebase Storage > Add bucket**.
> - Both work identically for the backend via `google-cloud-storage` and signed URLs. Use the exact bucket name in `GCS_BUCKET_NAME`.

#### 5.1.1 Creating Bucket and Configuring Public Read:
1. Go to **Cloud Storage** > **Buckets** > Click **Create**.
2. Name: `eventmocha-media-[PROJECT_ID]`.
3. Location: **Region** (e.g. `asia-south1` or `us-central1`).
4. Access control: **Uniform**.
5. Grant public read permission for generated visual assets:
   ```bash
   gcloud storage buckets add-iam-policy-binding gs://eventmocha-media-[PROJECT_ID] --member=allUsers --role=roles/storage.objectViewer
   ```

#### 5.1.2 Configuring CORS (Why and How):
- **Why CORS is necessary**: Web browsers enforce the Same-Origin Policy. When the frontend React app (running on `localhost:5173` or `<project-id>.web.app`) fetches an image or poster from `storage.googleapis.com`, the browser blocks client-side canvas processing, image exporting, or font rendering unless CORS headers are present.
- **Why `origin: ["*"]`**: Allows seamless asset rendering during local development (`localhost:5173`), staging preview channels, and production domains.
- **Why `responseHeader: ["*"]`**: Allows the browser to read response headers such as `Content-Type`, `Content-Length`, and `ETag`.

**Applying CORS via Cloud Shell / CLI:**
Create `cors.json`:
```json
[
  {
    "origin": ["*"],
    "method": ["GET", "HEAD", "PUT", "POST", "OPTIONS"],
    "responseHeader": ["*"],
    "maxAgeSeconds": 3600
  }
]
```
Apply to bucket:
```bash
gcloud storage buckets update gs://eventmocha-media-[PROJECT_ID] --cors-file=cors.json
```

**Configuring CORS manually in GCP Console:**
1. Open [Google Cloud Shell](https://shell.cloud.google.com).
2. Run the `gcloud storage buckets update gs://<YOUR_BUCKET> --cors-file=cors.json` command above. 

OR
Edit in `Configuration` tab `Cross-origin resource sharing` property.

---

### 5.2 Vertex AI Agent Engine Instance
Vertex AI Agent Engine provides persistent cloud-backed multi-agent session state for production.

#### Prerequisites & Setup Steps:
1. Ensure your active GCP project is set in the CLI:
   ```bash
   gcloud config set project <PROJECT_ID>
   ```
2. Ensure you have authenticated application credentials:
   ```bash
   gcloud auth application-default login
   ```
3. Ensure `GOOGLE_CLOUD_PROJECT` and `AGENT_ENGINE_LOCATION` (e.g. `asia-south1` or `us-central1`) are set in `apps/agent_service/app/.env`. Will fallback to `GOOGLE_CLOUD_LOCATION` if  `AGENT_ENGINE_LOCATION` isn't set.
4. Navigate to `apps/agent_service`, activate your virtual environment, and run the script:
   ```bash
   cd apps/agent_service
   
   source .venv/bin/activate
   python scripts/create_agent_engine.py
   # OR using uv:
   uv run python scripts/create_agent_engine.py
   ```
5. Copy the printed `AGENT_ENGINE_ID` (e.g. `1234567890123456789`) into your `.env` file and GitHub Secrets.

---

## 6. IAM Service Accounts & Roles

### Do we need service account key files?
> [!IMPORTANT]
> - **Deployed on Google Cloud (Cloud Run, Agent Runtime)**: **NO key file is required.** The runtime environment automatically provides credentials via the Google Cloud Metadata Server (Application Default Credentials).
> - **External CI/CD (GitHub Actions)**: **YES, a JSON key is required** only for the `eventmocha-deployer` service account because GitHub Actions runs outside Google Cloud.

---

### 6.1 Backend Runtime Service Account: `eventmocha-agent-sa`
Attached to the `eventmocha-agent-service` Cloud Run container at runtime.

```bash
PROJECT_ID="your-project-id"
SA_NAME="eventmocha-agent-svc-sa"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

# 1. Create Service Account
gcloud iam service-accounts create $SA_NAME \
  --display-name="EventMocha Agent Service Runtime"

# 2. Grant Required Roles
gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member="serviceAccount:$SA_EMAIL" \
  --role="roles/aiplatform.user"

gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member="serviceAccount:$SA_EMAIL" \
  --role="roles/datastore.user"

gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member="serviceAccount:$SA_EMAIL" \
  --role="roles/storage.objectAdmin"

gcloud projects add-iam-policy-binding $PROJECT_ID \
  --member="serviceAccount:$SA_EMAIL" \
  --role="roles/secretmanager.secretAccessor"
```

### 6.2 Workspace MCP Runtime Service Account: `eventmocha-mcp-sa`
Attached to the `eventmocha-workspace-mcp` Cloud Run container.
- Because `workspace-mcp` runs in stateless mode and executes actions using the **end-user's delegated OAuth token**, it does **not** need access to your GCP resources (Firestore, Storage, Vertex AI).
- A minimal service account with zero project roles is used:

```bash
MCP_SA_NAME="eventmocha-workspace-mcp-sa"
MCP_SA_EMAIL="${MCP_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud iam service-accounts create $MCP_SA_NAME \
  --display-name="EventMocha Workspace MCP Runtime"
```

### 6.3 Deployment Service Account: `eventmocha-deployer`
Used by GitHub Actions to deploy both Cloud Run services and Firebase Hosting.

```bash
DEPLOYER_NAME="eventmocha-deployer"
DEPLOYER_EMAIL="${DEPLOYER_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

# 1. Create Deployer Account
gcloud iam service-accounts create $DEPLOYER_NAME \
  --display-name="EventMocha GitHub Actions Deployer"

# 2. Grant Deployment Roles
roles=(
  "roles/run.admin"
  "roles/storage.admin"
  "roles/artifactregistry.admin"
  "roles/cloudbuild.builds.editor"
  "roles/cloudbuild.builds.builder"
  "roles/iam.serviceAccountUser"
  "roles/firebasehosting.admin"
  "roles/serviceusage.serviceUsageConsumer"
)

for role in "${roles[@]}"; do
  gcloud projects add-iam-policy-binding $PROJECT_ID \
    --member="serviceAccount:$DEPLOYER_EMAIL" \
    --role="$role"
done

# 3. Generate JSON Key for GitHub Actions
gcloud iam service-accounts keys create sa-key.json \
  --iam-account=$DEPLOYER_EMAIL
```

---

## 7. Environment Variables Matrix

> [!NOTE]
> The tables below list the **cloud infrastructure, security credentials, and deployment-dependent variables**.
> For application-internal defaults, feature toggles, and optional model name overrides, please refer directly to [`apps/web/.env.example`](file:///Volumes/Jaaga/repos/eventmocha/apps/web/.env.example) and [`apps/agent_service/app/.env.example`](file:///Volumes/Jaaga/repos/eventmocha/apps/agent_service/app/.env.example).

### 7.1 Web App Cloud Configuration (`apps/web/.env`)
| Variable Name | Purpose | Local Dev Example | Production (GitHub Secret) |
| :--- | :--- | :--- | :--- |
| `VITE_API_URL` | Base URL of backend | `http://localhost:8000` | `https://eventmocha-agent-service-xxx.run.app` |
| `VITE_FIREBASE_API_KEY` | Firebase Web API Key | `AIzaSy...` | Stored in GitHub Secrets |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Auth Domain | `eventmocha-xxx.firebaseapp.com` | Stored in GitHub Secrets |
| `VITE_FIREBASE_PROJECT_ID` | GCP / Firebase Project ID | `eventmocha-xxx` | `${{ secrets.GCP_PROJECT_ID }}` |
| `VITE_FIREBASE_STORAGE_BUCKET` | Storage Bucket Name | `eventmocha-media-xxx` | `${{ secrets.GCS_BUCKET_NAME }}` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | FCM Sender ID | `1234567890` | Stored in GitHub Secrets |
| `VITE_FIREBASE_APP_ID` | Firebase App ID | `1:123456:web:abcdef` | Stored in GitHub Secrets |

---

### 7.2 Agent Service Cloud Configuration (`apps/agent_service/app/.env`)
| Variable Name | Purpose | Local Dev Value | Production on Cloud Run |
| :--- | :--- | :--- | :--- |
| `RUNTIME_ENV` | Session backend mode | `local` (InMemory) | `production` (Vertex AI Engine) |
| `GOOGLE_GENAI_USE_VERTEXAI` | Model provider switch | `FALSE` (AI Studio Key) | `TRUE` (Vertex AI IAM) |
| `GOOGLE_API_KEY` | Gemini AI Studio API key | `AIzaSy...` | *(Not needed with Vertex AI)* |
| `GOOGLE_CLOUD_PROJECT` | GCP Project ID | `eventmocha-xxx` | `eventmocha-xxx` |
| `GOOGLE_CLOUD_LOCATION` | Default GCP Region | `asia-south1` | `asia-south1` (or `us-central1`) |
| `GOOGLE_CLOUD_VOICE_MODEL_LOCATION` | Region for Live Voice models | `asia-south1` | `asia-south1` (or `europe-west8`) |
| `AGENT_ENGINE_LOCATION` | Region for Agent Engine | `asia-south1` | `asia-south1` (or `us-central1`) |
| `AGENT_ENGINE_ID` | Vertex Session Engine resource | *(Optional locally)* | Created via script |
| `GCS_BUCKET_NAME` | Media storage bucket | `eventmocha-media-xxx` | `eventmocha-media-xxx` |
| `FIREBASE_PROJECT_ID` | Firebase token validation | `eventmocha-xxx` | `eventmocha-xxx` |
| `WORKSPACE_MCP_URL` | Workspace MCP endpoint | `http://localhost:8080/mcp` | Cloud Run URL of MCP service |
| `GOOGLE_OAUTH_CLIENT_ID` | OAuth Client ID | From GCP Credentials | From GCP Credentials |
| `GOOGLE_OAUTH_CLIENT_SECRET`| OAuth Client Secret | From GCP Credentials | From GCP Credentials |
| `WORKSPACE_REDIRECT_URI` | OAuth callback URL | `http://localhost:8000/auth/workspace/callback` | `https://<backend>/auth/workspace/callback` |
| `TOKEN_ENCRYPTION_KEY` | Fernet key for tokens | Generated via cryptography | Generated via cryptography |

> [!TIP]
> Generate `TOKEN_ENCRYPTION_KEY` with:
> ```bash
> python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
> ```

---

## 8. Google Workspace MCP Setup & Networking

### 8.1 How do Agent Service and MCP Server Communicate?
- **Communication Protocol**: FastMCP over **Streamable HTTP** (`POST <WORKSPACE_MCP_URL>`).
- **Do we need a VPC and subnets?** **No.**
  - Cloud Run services communicate securely over HTTPS.
  - In stateless mode (`WORKSPACE_MCP_STATELESS_MODE=true`), the MCP server acts as an authenticated proxy: every request must carry the user's Google OAuth access token (`Authorization: Bearer <ya29...>`).
  - Without a valid user token, tool invocations are rejected by the MCP server, providing zero-trust application-level security without the operational overhead of VPC connectors or private subnets.
- **Service Ingress**: You can set MCP Cloud Run ingress to `--allow-unauthenticated` (as authorization is enforced per-call via user OAuth tokens) or use Cloud Run IAM Service-to-Service invocation (`roles/run.invoker`).

### 8.2 Local Docker Execution
```bash
docker run -p 8080:8080 \
  -e MCP_ENABLE_OAUTH21=true \
  -e EXTERNAL_OAUTH21_PROVIDER=true \
  -e WORKSPACE_MCP_STATELESS_MODE=true \
  -e WORKSPACE_MCP_PERMISSIONS="gmail:drafts calendar:full tasks:manage" \
  ghcr.io/googleworkspace/workspace-mcp:latest \
  --transport streamable-http
```

### 8.3 Production Deployment (Cloud Run)
```bash
gcloud run deploy eventmocha-workspace-mcp \
  --image ghcr.io/googleworkspace/workspace-mcp:latest \
  --project $PROJECT_ID \
  --region asia-south1 \
  --service-account $MCP_SA_EMAIL \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars "MCP_ENABLE_OAUTH21=true,\
  EXTERNAL_OAUTH21_PROVIDER=true,\
  WORKSPACE_MCP_STATELESS_MODE=true,\
  WORKSPACE_MCP_PERMISSIONS=gmail:drafts calendar:full tasks:manage" \
  --args "--transport,streamable-http"
```

---

## 9. GitHub Actions CI/CD Secrets & Variables

In your repository on GitHub, navigate to **Settings** > **Secrets and variables** > **Actions**.

> [!NOTE]
> All workflow files (`deploy.yml`, `deploy-workspace-mcp.yml`, `cleanup.yml`) reference values using the `${{ secrets.<NAME> }}` syntax. Therefore, placing all entries into **Repository Secrets** will work seamlessly out of the box.
> If you prefer separating sensitive credentials from non-sensitive configuration values, place the sensitive items under **Secrets** and the configuration values under **Variables** (and update workflows to `${{ vars.<NAME> }}` for **Variables**).

### 9.1 Repository Secrets (Sensitive Credentials)

| Secret Name | Used In | Description / Source |
| :--- | :--- | :--- |
| `EM_DEPLOYER_SA_KEY` | `deploy-web.yml`<br>`deploy-agent.yml`<br>`deploy-workspace-mcp.yml`<br>`cleanup.yml` | Full JSON contents of the `sa-key.json` file for the deployment service account (`eventmocha-deployer`). |
| `VITE_FIREBASE_API_KEY` | `deploy-web.yml` | Firebase Web API Key from Firebase Console (Project Settings > General > Your apps). |
| `GOOGLE_OAUTH_CLIENT_SECRET` | `deploy-agent.yml`<br>`deploy-workspace-mcp.yml`<br>GCP Secret Manager | Web OAuth Client Secret from GCP Credentials for Google Workspace integration. |
| `TOKEN_ENCRYPTION_KEY` | `deploy-agent.yml`<br>GCP Secret Manager / Runtime | 32-byte Fernet key for encrypting user tokens stored in Firestore. |

---

### 9.2 Configuration Values (Repository Secrets or Variables)

| Name | Used In | Description / Source |
| :--- | :--- | :--- |
| `GCP_PROJECT_ID` | `deploy-web.yml`<br>`deploy-agent.yml`<br>`deploy-workspace-mcp.yml`<br>`cleanup.yml` | Google Cloud / Firebase Project ID (e.g. `eventmocha-489310`). |
| `GCS_BUCKET_NAME` | `deploy-web.yml`<br>`deploy-agent.yml` | Name of your GCS bucket for media assets (e.g. `eventmocha-media-489310`). |
| `EM_AGENT_SVC_SA` | `deploy-agent.yml`<br>`deploy-workspace-mcp.yml` | Email of the Service Account running the agent service (`eventmocha-agent-sa@<project-id>.iam.gserviceaccount.com`), attached to `eventmocha-agent-service` and granted invoker rights to `workspace-mcp`. |
| `EM_MCP_SVC_SA` | `deploy-workspace-mcp.yml` | Email of the Service Account attached to `workspace-mcp` (`eventmocha-workspace-mcp-sa@<project-id>.iam.gserviceaccount.com`). |
| `VITE_API_URL` | `deploy-web.yml` | Production Cloud Run URL of `eventmocha-agent-service` (e.g. `https://eventmocha-agent-service-xxx.asia-south1.run.app`). |
| `VITE_FIREBASE_AUTH_DOMAIN` | `deploy-web.yml` | `<project-id>.firebaseapp.com`. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `deploy-web.yml` | Cloud Messaging Sender ID from Firebase Project Settings. |
| `VITE_FIREBASE_APP_ID` | `deploy-web.yml` | Web App ID from Firebase Web App configuration (e.g. `1:123456789:web:abcdef`). |
| `AGENT_ENGINE_ID` | `deploy-agent.yml` | Vertex AI Agent Engine resource ID generated by `create_agent_engine.py` (e.g. `projects/.../locations/.../reasoningEngines/...` or numeric ID). |
| `AGENT_ENGINE_LOCATION` | `deploy-agent.yml` | Region where Agent Engine was provisioned (defaults to `asia-south1`). |
| `GOOGLE_CLOUD_VOICE_MODEL_LOCATION` | `deploy-agent.yml` | Specific region for Gemini Live audio models (defaults to `europe-west8`). |
| `GOOGLE_OAUTH_CLIENT_ID` | `deploy-agent.yml`<br>`deploy-workspace-mcp.yml` | Web OAuth Client ID from GCP Credentials. |
| `WORKSPACE_MCP_URL` | `deploy-agent.yml` | Production Cloud Run URL of `workspace-mcp` + `/mcp` (e.g. `https://workspace-mcp-xxx.asia-south1.run.app/mcp`). |
| `WORKSPACE_REDIRECT_URI` | `deploy-agent.yml` | Production OAuth callback URL (e.g. `https://eventmocha-agent-service-xxx.asia-south1.run.app/api/auth/workspace/callback`). |
| `FRONTEND_ORIGIN` | `deploy-agent.yml` | Firebase Hosting origin URL (e.g. `https://<project-id>.web.app`). |

---

### 9.3 Initial Deployment Bootstrapping Sequence

Because Cloud Run assigns unique URLs upon initial service creation, follow this sequential bootstrap order when deploying for the first time:

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant GH as GitHub Actions
    participant MCP as Cloud Run (workspace-mcp)
    participant Agent as Cloud Run (agent-service)
    participant Web as Firebase Hosting (web)
    participant GCP as GCP OAuth Credentials

    Dev->>GH: 1. Trigger deploy-workspace-mcp.yml
    GH->>MCP: Build & deploy workspace-mcp
    MCP-->>GH: Deployed URL: https://workspace-mcp-xxx.run.app
    Dev->>GH: Set secret: WORKSPACE_MCP_URL = https://workspace-mcp-xxx.run.app/mcp

    Dev->>GH: 2. Trigger deploy-agent.yml (initial run)
    GH->>Agent: Deploy eventmocha-agent-service
    Agent-->>GH: Deployed URL: https://eventmocha-agent-service-xxx.run.app

    Dev->>GH: 3. Set secrets with provisioned URLs:
    Note over Dev,GH: VITE_API_URL = https://eventmocha-agent-service-xxx.run.app<br/>WORKSPACE_REDIRECT_URI = https://eventmocha-agent-service-xxx.run.app/api/auth/workspace/callback<br/>FRONTEND_ORIGIN = https://<project-id>.web.app

    Dev->>GCP: 4. Add to Web OAuth Client Credentials:
    Note over Dev,GCP: Authorized Redirect URI: https://eventmocha-agent-service-xxx.run.app/api/auth/workspace/callback<br/>Authorized Origin: https://<project-id>.web.app

    Dev->>GH: 5. Trigger deploy-web.yml
    GH->>Web: Build with VITE_API_URL & deploy to Firebase Hosting
    Note over GH,Web: Subsequent pushes only deploy the specific app that changed!
```

---
## 10. Deployment to Google Cloud

### Key Distinction: How the Two Workflows Trigger

1. **`deploy-workspace-mcp.yml` is `workflow_dispatch` (Manual Trigger)**:
   It does **not** deploy automatically on `git push` (this prevents slow container rebuilds of MCP on every regular code commit).
2. **`deploy-agent.yml` and `deploy-web.yml` are `push: [main]` + `workflow_dispatch`**:
   They deploy automatically on every push to `main` on specified paths.

### Step-by-Step Sequence for 1st time deployment

#### 0: Pre-requisite Secrets (Set Before First Deploy)
In your GitHub repository, navigate to **Settings** -> **Secrets and variables** -> **Actions** -> **Repository secrets** and add:

| Secret Name | Source / Example |
| :--- | :--- |
| **`GCP_PROJECT_ID`** | Your Google Cloud / Firebase project ID (e.g. `eventmocha-489310`) |
| **`GCS_BUCKET_NAME`** | Your Cloud Storage bucket name (e.g. `eventmocha-media-489310`) |
| **`EM_DEPLOYER_SA_KEY`** | Full JSON contents of `sa-key.json` for `eventmocha-deployer` |
| **`EM_AGENT_SVC_SA`** | `eventmocha-agent-svc-sa@<project-id>.iam.gserviceaccount.com` |
| **`EM_MCP_SVC_SA`** | `eventmocha-workspace-mcp-sa@<project-id>.iam.gserviceaccount.com` |
| **`GOOGLE_OAUTH_CLIENT_ID`** | Web OAuth Client ID from GCP Credentials |
| **`GOOGLE_OAUTH_CLIENT_SECRET`** | Web OAuth Client Secret from GCP Credentials |
| **`TOKEN_ENCRYPTION_KEY`** | 32-byte base64-encoded Fernet key (generated via `cryptography.fernet.Fernet.generate_key()`) |
| **`AGENT_ENGINE_ID`** | Vertex AI Agent Engine resource ID (from `create_agent_engine.py`) |
| **`VITE_FIREBASE_API_KEY`** | `apiKey` from Firebase Console (Project Settings > General > Your Web App) |
| **`VITE_FIREBASE_AUTH_DOMAIN`** | `<project-id>.firebaseapp.com` |
| **`VITE_FIREBASE_APP_ID`** | `appId` from Firebase Console (e.g. `1:123456789:web:abcdef`) |
| **`VITE_FIREBASE_MESSAGING_SENDER_ID`**| `messagingSenderId` from Firebase Console |

#### 1. Push code to GitHub
Commit and push the workflows and codebase to `main`.

#### 2. Manually trigger `Deploy Workspace MCP`
* In your GitHub repo, go to the **Actions** tab.
* Click **Deploy Workspace MCP** in the left sidebar.
* Click **Run workflow** -> **Run workflow** (branch: `main`).
* When it finishes, view the step **Get service URL** in the logs (e.g. `https://workspace-mcp-496339779792.asia-south1.run.app`).

#### 3. Add `WORKSPACE_MCP_URL` to GitHub Secrets
* Set **`WORKSPACE_MCP_URL`** = `https://workspace-mcp-496339779792.asia-south1.run.app/mcp`.

#### 4. Run `Deploy Agent Service` (`deploy.yml`)
1. In GitHub **Actions** -> Select **Deploy Agent Service** -> Click **Run workflow** (branch: `main`).
2. When complete, copy the deployed Cloud Run service URL from the logs (e.g., `https://eventmocha-agent-service-496339779792.asia-south1.run.app`).

#### 5. Set Production URL Secrets & Configure GCP OAuth settings
1. In GitHub Repository Secrets, add/update:
   * **`VITE_API_URL`**: `https://eventmocha-agent-service-496339779792.asia-south1.run.app`
   * **`WORKSPACE_REDIRECT_URI`**: `https://eventmocha-agent-service-496339779792.asia-south1.run.app/api/auth/workspace/callback`
   * **`FRONTEND_ORIGIN`**: `https://<your-project-id>.web.app`
2. In **GCP Console** $\to$ **APIs & Services** -> **Credentials** -> Click your **Web OAuth Client**:
   * **Authorized redirect URIs**: Add `https://eventmocha-agent-service-496339779792.asia-south1.run.app/api/auth/workspace/callback`
   * **Authorized JavaScript origins**: Add `https://<your-project-id>.web.app` and `https://<your-project-id>.firebaseapp.com`
   * Click **Save**.

#### 6. Re-run `Deploy Web App`
1. In GitHub **Actions** -> Select **Deploy Web App** -> Click **Run workflow** (branch: `main`).
2. This compiles the frontend with your live `VITE_API_URL` and Firebase credentials and publishes to Firebase Hosting.


From then on, every regular push to `main` automatically deploys web and agent services (depending on path to which changes apply) with full production wiring!

#### Step 7: Verify Live Application
Visit `https://<your-project-id>.web.app`:
* Sign in or Sign up with email/password.
* Connect Google Workspace (OAuth flow verifies `WORKSPACE_REDIRECT_URI` and MCP connectivity).
* Create an event and verify multimodal generation and real-time audio/chat streaming!

---

## 11. Step-by-Step Verification & Testing

### 11.1 Local Development Checklist
- [ ] `apps/web/.env` populated with Firebase credentials and `VITE_API_URL=http://localhost:8000`.
- [ ] `apps/agent_service/app/.env` populated with `GOOGLE_API_KEY` (Gemini AI Studio key) and `RUNTIME_ENV=local`.
- [ ] Agent service starts cleanly:
  ```bash
  cd apps/agent_service && uv run uvicorn app.main:app --reload --port 8000
  ```
- [ ] Health check responds: `curl http://localhost:8000/api/health` returns `{"status":"ok"}`.
- [ ] Web client starts cleanly:
  ```bash
  cd apps/web && pnpm run dev
  ```
- [ ] User can sign up, create an event, and receive streaming agent responses via WebSocket in text mode.

---

### 11.2 Production Deployment Checklist
- [ ] Firebase Hosting initialized and active (`<project-id>.web.app`).
- [ ] Cloud Run services (`eventmocha-agent-service` and `eventmocha-workspace-mcp`) deployed and healthy.
- [ ] GitHub Actions workflow triggers on push to `main` and passes all build/deploy steps.
- [ ] Vertex AI Agent Engine active and storing multi-turn session states across page refreshes.
- [ ] GCS bucket serves generated posters and video assets through public signed URLs.
- [ ] Google Workspace OAuth consent dialog launches, grants consent, and agent generates calendar events and email drafts.
