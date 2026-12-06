# My Life OS — Personal Productivity Dashboard

A modern, minimal personal productivity web application built around the guiding philosophy: **"Never restart. Resume."**

---

## 🚀 Overview

- **Stage 1 (Foundation)**: Core responsive dashboard layout, persistent sidebar navigation, modular UI components, and Dexie.js database schema foundations.
- **Stage 2 (Local AI with LM Studio)**: Integration of local AI assistant **LifeOS Intelligence** powered by **Qwen3 8B** running locally in LM Studio (`http://127.0.0.1:1234`), local Express backend, grounded IndexedDB context retrieval, deterministic metrics calculation, and user-in-the-loop action proposals.
- **Stage 2.1 (Personal Data Management & Persistence)**: Safe removal of placeholder demo data, full CRUD task & project management, milestone tracking, multi-session persistent chat history in IndexedDB, and JSON data backup export & import.
- **Phase 6.3 (Intelligent Context Retrieval & Scoped Scoping)**: Client-side context retrieval engine in `src/services/aiContext.ts`, project-aware intent classification and tolerant name matching in `src/services/projectMatcher.ts`, strict scoping to matched projects, unambiguous clarification handling, and zero generic-task leakage on missing projects. Backend `/api/chat` receives the grounded context package and injects it into the LM Studio system prompt.

---

## 🧠 Phase 6 AI Context & Retrieval Architecture

### 1. Unified Context Retrieval Path
- **Context Construction**: Assembled on demand by `buildRelevantContext(userQuery)` in `src/services/aiContext.ts`.
- **Primary Source of Truth**: MongoDB (via Express REST API). Gracefully falls back to local IndexedDB if MongoDB is unreachable.
- **Backend Role (`/api/chat`)**: Receives the pre-assembled `context` string via POST payload, embeds it within the strict grounding system prompt, and streams completions from the local LM Studio instance (`http://127.0.0.1:1234`).
- **Architecture Note**: There is no separate `server/contextEngine.ts` file, and no `USE_SERVER_CONTEXT` / `VITE_USE_SERVER_CONTEXT` feature flag. The application operates on a single unified context-building pipeline in `src/services/aiContext.ts`.

### 2. Project-Aware Scoped Retrieval (`projectMatcher.ts`)
- **Intent Classification**: Uses `detectProjectIntent(userQuery, projects)` to differentiate single-project queries (e.g., *"Show me tasks for SurplusLink"*) from general task planning (e.g., *"What should I work on next?"*) or general project reviews (e.g., *"Help me plan my active projects"*).
- **Matching Priority**: Exact normalised title match > Unambiguous substring match ($\ge 3$ characters). Rejects single-character or overly broad fragments.
- **Three Scoping Outcomes**:
  - **Single Match**: Scopes `CONFIRMED RELEVANT TASKS` strictly to `task.projectId === project.id`. Distinguishes completed vs pending tasks.
  - **Ambiguous Match**: Returns zero tasks, lists candidate projects, and directs the model to ask the user for clarification.
  - **No Match**: Returns zero tasks, explicitly reports that the project was not found in MongoDB, and strictly forbids generic task substitution.

---

## 💾 Personal Data Management & Persistence Architecture

### 1. Where the Data is Stored
All your personal data is stored 100% locally in your browser's **IndexedDB** database named `MyLifeOSDatabase` using **Dexie.js**. It never leaves your machine.

### 2. Automatic Saving
Every creation, edit, deletion, completion toggle, or milestone change commits immediately to IndexedDB asynchronously without requiring manual save buttons. Reactive state reloads ensure your UI updates instantly across all views.

### 3. Safe Removal of Placeholder / Demo Data
- Sample tasks, projects, and habits are tagged with an `isDemo: true` flag.
- Both the **Tasks** page and **Settings** page feature a **[Remove Demo Records]** button.
- When clicked, a confirmation dialog appears:
  - Deletes **only** the 4 placeholder tasks and 3 placeholder projects.
  - **Preserves all user-created records**.
  - Sets `demo_data_cleared: true` in your settings table so demo records are **never re-inserted** on subsequent visits.

### 4. Backup & Restore (JSON)
Located in **Settings > Personal Data Management & Backup**:
- **Export Backup (JSON)**: Serializes your entire local database (tasks, projects, milestones, habits, settings, and chat history) into a portable JSON file downloaded to your device.
- **Import Backup (JSON)**: Select any previously exported `.json` file. The application validates the structure before modifying IndexedDB and lets you choose between:
  - **Merge with existing data**: Retains your current records and appends backup items.
  - **Replace entire database (Caution)**: Safely wipes current tables and restores the backup snapshot.

### 5. Persistent Local Chat History
- LifeOS Intelligence conversations are stored in IndexedDB under `chatSessions` and `chatMessages`.
- Refreshing the browser or closing the app preserves your ongoing and previous conversations.
- Click **"New Chat"** to start a fresh thread anytime.
- Click **"History"** to switch between conversations or delete a conversation with confirmation.

---

## 🛠️ How to Run the Application

### 1. Ensure LM Studio is Running
- Server address: `http://127.0.0.1:1234`
- Loaded model: `qwen/qwen3-8b`

### 2. Start the Local Express Backend
In one terminal window:
```bash
npm run server
```
*Backend runs locally on `http://127.0.0.1:3001` and connects to LM Studio.*

### 3. Start the Frontend
In a second terminal window:
```bash
npm run dev
```
*Open `http://localhost:5173` in your browser.*

### 4. Run the Automated Verification Suites
```bash
# Stage 2: AI & LM Studio connection test suite
npx tsx tests/stage2Verification.ts

# Stage 2.1: Data persistence, demo cleanup, CRUD & backup test suite
npx tsx tests/dataPersistenceVerification.ts
```

### 5. Production Build
```bash
npm run build
```
*(Verified: TypeScript compiles with 0 errors).*
