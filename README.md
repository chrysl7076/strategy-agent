# Strategy Analyst Agent

An AI-powered business strategy tool that runs multiple analytical frameworks against any business idea — simultaneously streaming results to the browser as each analysis completes. Built with a self-correcting agentic pipeline backed by Groq's inference API.

---

## What it does

Submit a business idea and the agent:

1. **Selects** the most relevant strategic frameworks for that specific idea
2. **Runs** each framework analysis sequentially, passing prior results as context
3. **Self-scores** each output (depth, specificity, actionability) using the LLM as a judge
4. **Retries** any analysis that scores below 7/10, incorporating the critique
5. **Synthesises** all frameworks into a Strategic Summary with five actionable recommendations
6. **Streams** every step to the browser in real time via Server-Sent Events

---

## Agentic architecture

This is not a single prompt-and-response system. The agent executes a **dynamic, multi-step reasoning pipeline** where each step informs the next.

```
User Input
    │
    ▼
┌─────────────────────────────────┐
│  selectFrameworks               │  LLM picks 4 of 7 available
│  (dynamic planning step)        │  frameworks suited to the idea
└────────────────┬────────────────┘
                 │
     ┌───────────▼────────────┐
     │  For each framework:   │  ← sequential, with 2s delay to
     │                        │    respect Groq rate limits
     │  1. analyseFramework   │  Full framework analysis; receives
     │     (with prior ctx)   │  all previous results as context
     │                        │
     │  2. scoreOutput        │  LLM judges its own output 1–10
     │     (self-evaluation)  │  and writes a critique paragraph
     │                        │
     │  3. reanalyseFramework │  Only runs if score < 7;
     │     (self-correction)  │  uses critique to produce a
     │                        │  deeper revised analysis
     └───────────┬────────────┘
                 │
    ┌────────────▼─────────────┐
    │  generateSummary         │  Senior consultant persona;
    │  (synthesis pass)        │  synthesises all frameworks into
    │                          │  5 specific recommendations
    └──────────────────────────┘
```

### Key agentic properties

| Property | How it works here |
|---|---|
| **Dynamic planning** | Framework selection is decided by the LLM per idea — not hardcoded |
| **Context accumulation** | Each analysis is appended to a growing context window passed to subsequent calls |
| **Self-evaluation** | The model scores its own output with structured JSON critique |
| **Self-correction** | A retry loop re-runs weak analyses with explicit critique feedback |
| **Real-time streaming** | SSE pushes `framework_start`, `framework_scoring`, `framework_retry`, `framework_done`, and `summary_done` events as they happen |

### Available frameworks

SWOT · Porter's 5 Forces · PESTEL · VRIO · BCG Matrix · Stakeholder Analysis · Eisenhower Matrix

---

## Tech stack

| Layer | Technology |
|---|---|
| **LLM inference** | [Groq](https://groq.com) — `llama-3.1-8b-instant` |
| **Backend** | Node.js · Express · Server-Sent Events |
| **Frontend** | React 18 (Create React App) |
| **Dev tooling** | nodemon · concurrently |
| **PDF export** | html2pdf.js |
| **Fonts** | Inter (Google Fonts) |

---

## Project structure

```
strategy-agent/
├── server/
│   ├── index.js        # Express server, SSE endpoint
│   ├── agent.js        # Agentic pipeline (all LLM calls)
│   └── package.json
├── client/
│   ├── src/
│   │   ├── App.js      # React UI, SSE client, progress tracker
│   │   └── App.css     # Design system
│   ├── public/
│   │   └── index.html
│   └── package.json
└── package.json        # Root — concurrently scripts
```

---

## Prerequisites

- **Node.js** v18 or higher
- A **Groq API key** — free tier available at [console.groq.com](https://console.groq.com)

---

## Environment variables

Create a `.env` file inside the `server/` directory:

```bash
# server/.env

GROQ_API_KEY=your_groq_api_key_here

# Optional — defaults to 3001
PORT=3001
```

The `.env` file is loaded by `dotenv` at server startup. The React client proxies `/api/*` requests to the server (configured in `client/package.json`), so no client-side env vars are needed.

---

## Setup

```bash
# 1. Clone the repository
git clone <repo-url>
cd strategy-agent

# 2. Install all dependencies (root + server + client)
npm run install:all

# 3. Add your Groq API key
echo "GROQ_API_KEY=your_key_here" > server/.env
```

---

## Running locally

```bash
npm run dev
```

This starts both processes concurrently:

| Process | URL | Description |
|---|---|---|
| React client | http://localhost:3000 | Development build with hot reload |
| Express server | http://localhost:3001 | API server with nodemon |

Open **http://localhost:3000** in your browser.

### Individual processes

```bash
# Server only
npm run server

# Client only
npm run client
```

---

## How to use

1. Enter a business idea in the text area — be specific about the market, target customer, and value proposition
2. Click **Run Analysis**
3. Watch the sticky progress bar track each framework through `Analysing → Scoring → (Retry if needed) → Done`
4. Scroll through the individual framework cards as they stream in — each shows a colour-coded quality score (green 8–10, amber 6–7, red below 6)
5. The **Strategic Summary** appears once all frameworks are complete
6. Click **↓ Export PDF** to save the full report

---

## Rate limiting

Groq's free tier enforces per-minute token limits. The agent inserts a **2-second delay between framework API calls** to stay within quota. If you hit rate limit errors, increase the delay in `server/agent.js`:

```js
// server/agent.js — bottom of the framework loop
if (i < frameworks.length - 1) {
  await new Promise(resolve => setTimeout(resolve, 2000)); // adjust as needed
}
```
