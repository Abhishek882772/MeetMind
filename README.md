# MeetMind — Instant AI Meeting Intelligence

> **From conversations to clear decisions.**
> A browser-first AI meeting intelligence platform that captures microphone and shared meeting-tab audio, streams sub-2-second speaker-attributed transcripts, and turns calls into traceable decisions, action items, and shareable read-only notes the moment the call ends. No install required.

---

## Why MeetMind Stands Out

Recording and summarizing calls is commoditized. **MeetMind** focuses on **Decision Traceability**:

- **Dual-Channel Speaker Attribution**: Captures local microphone (`You`) and shared browser tab (`Tab Audio` with diarized `Speaker 1`, `Speaker 2`, ...) on separate streaming channels before mixing for recording playback.
- **Decision Traceability**: Every confirmed decision and action item links directly to its supporting `segmentId`, verbatim quote, and exact timestamp (`00:08:42`). Clicking a decision jumps straight to the transcript moment and seeks the call recording.
- **Zero-Install Browser Experience**: Works on desktop Chrome and Edge using `getUserMedia`, `getDisplayMedia`, Web Audio API, `MediaRecorder`, and Socket.IO.
- **Instant Read-Only Sharing**: Generates cryptographically random share tokens (stored as SHA-256 hashes) with configurable expiration, revocation, and opt-in audio playback — no viewer login required.
- **Meeting Memory**: Ask natural-language questions across past meetings (*"What did we decide on pricing?"*) and jump straight to grounded speaker citations.
- **Jira & Azure DevOps Webhook Export**: Dispatch approved action items with timestamps and source quotes directly to your issue tracker or automation pipeline.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Chrome / Edge Browser (Next.js App)"]
    MIC["getUserMedia (Mic)"] -->|PCM16 16kHz| WSClient["Socket.IO Client"]
    TAB["getDisplayMedia (Tab Audio)"] -->|PCM16 16kHz| WSClient
    MIC --> MIX["Web Audio Mixer + MediaRecorder"]
    TAB --> MIX
    MIX -->|WebM/Opus Upload| REST["REST API"]
  end

  subgraph Backend["Persistent Streaming Server (Node.js + Express + Socket.IO)"]
    WSClient --> GATEWAY["Meeting Socket Gateway"]
    REST --> ROUTES["Auth / Meetings / Shares / Webhook"]
    GATEWAY -->|Live Stream| DG["Deepgram Streaming WebSocket"]
    DG -->|Interim & Final + Diarization| GATEWAY
    GATEWAY -->|On Stop| AI["Intelligence Engine (Gemini / OpenAI / Map-Reduce)"]
    ROUTES --> DB["MongoDB Atlas / Local JSON Fallback"]
    AI --> DB
  end
```

---

## Monorepo Structure

```text
meetmind/
├── apps/
│   ├── web/                 # Next.js 15 + React 19 + TypeScript + Tailwind CSS
│   └── server/              # Express + Socket.IO + Deepgram + Gemini/OpenAI + Mongoose
├── packages/
│   └── shared/              # Shared TypeScript DTOs, socket events, and formatters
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
- **Live Speech-to-Text**: Uses `DEEPGRAM_API_KEY` for real-time WebSocket transcription & remote tab diarization; otherwise falls back to browser Web Speech API + the built-in **2-Person Showcase Demo**.
- **AI Intelligence**: Uses `GEMINI_API_KEY` or `OPENAI_API_KEY` for structured JSON extraction + map-reduce summarization; otherwise uses a built-in deterministic extractive analyzer so nothing breaks.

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
| `POST` | `/api/meetings/:id/stop` | Stop meeting and generate AI intelligence |
| `POST` | `/api/meetings/:id/highlights` | Save timestamped live highlight |
| `PATCH` | `/api/meetings/:id/speakers/:key` | Rename speaker label |
| `POST` | `/api/meetings/:id/share` | Generate read-only share link |
| `DELETE` | `/api/meetings/:id/share` | Revoke active share link |
| `GET` | `/api/share/:token` | Public read-only shared notes |
| `POST` | `/api/meetings/:id/export-webhook` | Send action items to Jira / Azure DevOps / webhook |
| `POST` | `/api/meetings/ask` | Query Meeting Memory across past meetings |

---

## Showcase Demo Flow

1. Open `http://localhost:3000` and click **Launch Instant Demo Workspace**.
2. Create a meeting and click **Record Mic + Shared Tab** (or **Run 2-Person Demo**).
3. Watch speaker-attributed words and latency appear live, press `H` to bookmark a highlight, then click **Stop & Generate Notes**.
4. Click any extracted decision or action item to jump straight to the source transcript segment and audio timestamp.
5. Click **Share Notes** and open the generated `/share/<token>` URL in an incognito window.
6. <img width="1200" height="896" alt="image" src="https://github.com/user-attachments/assets/8544a07a-d4b0-4e65-be7c-3f6e684f7ed4" />

