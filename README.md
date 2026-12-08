# MeetMind — Instant AI Meeting Intelligence

> **From conversations to clear decisions.**
> A browser-first AI meeting intelligence platform that captures microphone and shared meeting-tab audio, streams sub-2-second speaker-attributed transcripts, and turns calls into traceable decisions, action items, and shareable read-only notes the moment the call ends. No install required.

---

## Why MeetMind Stands Out

Recording and summarizing calls is commoditized. **MeetMind** focuses on **Decision Traceability**:

- **Dual-Channel Speaker Attribution**: Captures local microphone (`You`) and shared browser tab (`Tab Audio` with diarized `Speaker 1`, `Speaker 2`, ...) on separate streaming channels before mixing for recording playback.
- **Decision Traceability**: Every confirmed decision and action item links directly to its supporting `segmentId`, verbatim quote, and exact timestamp (`00:08:42`). Clicking a decision jumps straight to the transcript moment and seeks the call recording.
- **Dual-Fork Async Pipeline**: Separates durable persistence (`Persistence Queue -> MongoDB`) from filtered AI extraction & semantic indexing (`Database Filter -> Intelligence Queue -> LLM -> Cache & Vector Index`) so live streaming stays fast and non-blocking.
- **Zero-Install Browser Experience**: Works on desktop Chrome and Edge using `getUserMedia`, `getDisplayMedia`, Web Audio API, `MediaRecorder`, and Socket.IO.
- **Instant Read-Only Sharing**: Generates cryptographically random share tokens (stored as SHA-256 hashes) with configurable expiration, revocation, and opt-in audio playback — no viewer login required.
- **Meeting Memory**: Ask natural-language questions across past meetings (*"What did we decide on pricing?"*) using the semantic vector index and jump straight to grounded speaker citations.
- **Jira & Azure DevOps Webhook Export**: Dispatch approved action items with timestamps and source quotes directly to your issue tracker or automation pipeline.

---

## Architecture Fork Flow

MeetMind follows a two-stage **forked streaming & intelligence architecture**:

### 1. End-to-End Real-Time Audio & Intelligence Flow

```mermaid
flowchart TD
  CLIENT["Browser Client (Next.js)"]
  MIC["Microphone (getUserMedia)"]
  TAB["Meeting Tab (getDisplayMedia)"]
  AUDIO["Audio Processing Layer (16kHz PCM Resampling, Chunking, Timestamps)"]
  WS["Secure WebSocket Audio Stream (Socket.IO)"]
  STT["Streaming Speech Recognition (Deepgram Live / Web Speech Fallback)"]
  CORE["Node.js + Express + Socket.IO Gateway"]

  CLIENT --> MIC
  CLIENT --> TAB
  MIC --> AUDIO
  TAB --> AUDIO
  AUDIO <-->|"Bidirectional Live Chunks & Interim Transcripts"| WS
  WS <--> STT
  STT --> CORE

  CORE -->|"Fork A: Durable Write"| MDB["MongoDB (Meetings, Transcripts, Shares)"]
  CORE -->|"Fork B: Filtered AI"| LLM["LLM Engine (Summary, Decisions, Action Items)"]

  MDB <--> MI["Meeting Intelligence & Decision Traceability UI"]
  LLM <--> MI
```

### 2. Dual-Fork Request, Queue & Vector Memory Pipeline

When a transcript segment is finalized or a call ends, the gateway (`apps/server/src/services/pipeline/forkPipeline.ts`) forks work into two independent keyed async queues:

```mermaid
flowchart TD
  REQ["Incoming Finalized Segment / Stop Request"] --> GW["Gateway Router & Socket Handler"]

  %% Left Fork: Persistence Path
  GW -->|"Left Fork: Durable Storage"| PQ["Persistence Queue (Keyed Async Queue)"]
  PQ --> MONGO["MongoDB Atlas (or Local JSON Fallback)"]

  %% Right Fork: Filtered Intelligence & Semantic Memory Path
  GW -->|"Right Fork: Intelligence Path"| FILTER["Database Filter (Remove fillers, empty lines, duplicates)"]
  FILTER --> IQ["Intelligence Queue (Keyed Async Queue)"]
  IQ --> LLM2["LLM Engine (Gemini / OpenAI / Map-Reduce Summary & Extraction)"]
  LLM2 --> CACHE["Fast Notes Cache + Semantic Vector Index (vectorMemory.ts)"]
  CACHE --> MEM["Meeting Memory Q&A & Instant Read-Only Notes"]
```

| Stage | Fork / Layer | Responsibility | Implementation |
| :--- | :--- | :--- | :--- |
| **Capture** | Browser Audio Layer | Dual-channel `16 kHz` `linear16` PCM resampling, chunking, timestamps & `MediaRecorder` mix | [useMeetingRecorder.ts](apps/web/src/hooks/useMeetingRecorder.ts) |
| **Transport** | Secure WebSocket | Low-latency bidirectional streaming for audio chunks, partial words, highlights & completion | [meetingSocket.ts](apps/server/src/sockets/meetingSocket.ts) |
| **Recognition** | Streaming STT | Live `nova-3` / `nova-2` transcription + tab speaker diarization (auto-fallback to Web Speech) | [deepgramStream.ts](apps/server/src/services/stt/deepgramStream.ts) |
| **Left Fork** | Persistence Queue → DB | Ordered writes of meetings, segments, speakers, highlights, notes & hashed share tokens | [forkPipeline.ts](apps/server/src/services/pipeline/forkPipeline.ts) & [store.ts](apps/server/src/db/store.ts) |
| **Right Fork** | Database Filter → Queue → LLM | Strips filler/duplicates, runs structured JSON extraction + map-reduce for long meetings | [intelligence.ts](apps/server/src/services/ai/intelligence.ts) |
| **Memory** | Cache & Vector Index | Fast notes lookup + TF-IDF cosine vector index powering cross-meeting Q&A citations | [vectorMemory.ts](apps/server/src/services/pipeline/vectorMemory.ts) |

---

## Monorepo Structure

```text
meetmind/
├── apps/
│   ├── web/                       # Next.js 15 + React 19 + TypeScript + Tailwind CSS
│   │   └── src/
│   │       ├── app/               # Dashboard, /meetings/[id], and public /share/[token]
│   │       ├── components/        # MeetingWorkspace, MeetingIntelligenceBoard, ShareDialog, WebhookDialog
│   │       └── hooks/             # useMeetingRecorder (Web Audio, getDisplayMedia, Socket.IO)
│   └── server/                    # Express + Socket.IO + Deepgram + Gemini/OpenAI + Mongoose
│       └── src/
│           ├── config/            # Environment loader
│           ├── db/                # Mongoose models + MongoDB/JSON dual-mode repository
│           ├── routes/            # Auth, Meetings, Shares, System capabilities
│           ├── services/
│           │   ├── ai/            # Structured extraction, map-reduce, Meeting Memory Q&A
│           │   ├── pipeline/      # Dual-fork async queues, Database Filter, Cache & Vector Index
│           │   └── stt/           # Deepgram Live WebSocket streaming client
│           └── sockets/           # Socket.IO real-time meeting gateway
├── packages/
│   └── shared/                    # Shared TypeScript DTOs, socket events, and formatters
├── .env.example
└── package.json
```

---

## Quick Start (Local Development)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` in the repository root:
```bash
cp .env.example .env
```

MeetMind works **immediately out of the box** even before you add external API keys:
- **Database**: Uses `MONGODB_URI` if set; otherwise automatically persists to `apps/server/data/meetmind-db.json`.
- **Live Speech-to-Text**: Uses `DEEPGRAM_API_KEY` (`nova-3` / `nova-2`) for real-time WebSocket transcription & remote tab diarization; otherwise falls back to Chrome/Edge Web Speech API + the built-in **2-Person Showcase Demo**.
- **AI Intelligence**: Uses `GEMINI_API_KEY` or `OPENAI_API_KEY` for structured JSON extraction + map-reduce summarization; otherwise uses a built-in deterministic extractive analyzer.

### 3. Run both frontend and streaming backend
```bash
npm run dev
```

- Frontend: `http://localhost:3000`
- Backend API & WebSocket: `http://localhost:4000`

---

## API Reference

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/system/capabilities` | Active DB, STT, and LLM provider status |
| `POST` | `/api/auth/register` | Create account |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/demo` | 1-click demo workspace login |
| `GET` | `/api/meetings` | List user's meetings |
| `POST` | `/api/meetings` | Create meeting room |
| `GET` | `/api/meetings/:id` | Get meeting, speakers, segments, notes, highlights |
| `POST` | `/api/meetings/:id/audio` | Upload recorded WebM/Opus audio |
| `POST` | `/api/meetings/:id/stop` | Stop meeting and run intelligence fork |
| `GET` | `/api/meetings/:id/notes` | Get cached or persisted meeting notes |
| `POST` | `/api/meetings/:id/highlights` | Save timestamped live highlight |
| `PATCH` | `/api/meetings/:id/speakers/:key` | Rename speaker label |
| `POST` | `/api/meetings/:id/share` | Generate read-only share link |
| `DELETE` | `/api/meetings/:id/share` | Revoke active share link |
| `GET` | `/api/share/:token` | Public read-only shared notes |
| `POST` | `/api/meetings/:id/export-webhook` | Send action items to Jira / Azure DevOps / webhook |
| `POST` | `/api/meetings/ask` | Query Meeting Memory vector index across past meetings |

---

## Showcase Demo Flow

1. Open `http://localhost:3000` and click **Launch Instant Demo Workspace**.
2. Create a meeting and click **Record Mic + Shared Tab** (or **Run 2-Person Demo**).
3. Watch speaker-attributed words and latency appear live, press `H` to bookmark a highlight, then click **Stop & Generate Notes**.
4. Click any extracted decision or action item to jump straight to the source transcript segment and audio timestamp.
5. Click **Share Notes** and open the generated `/share/<token>` URL in an incognito window.
6. <img width="1200" height="896" alt="image" src="https://github.com/user-attachments/assets/8544a07a-d4b0-4e65-be7c-3f6e684f7ed4" />

