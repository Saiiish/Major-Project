# Cloud Guardian

Final-year project prototype for **multi-cloud anomaly detection + explainable AI/ML + graph reasoning**.

This app demonstrates:
- Single sign-on style entry (mocked for presentation)
- Multi-cloud observability dashboard (AWS, GCP, Azure)
- Realistic mock cloud activity logs and usage analytics
- **Rule-based anomaly detector** plus **logistic regression** on handcrafted audit features (transparent ML)
- **Entity graph** (actor / service / resource) with **two-layer GCN-style message passing** (prototype in TypeScript)
- Optional **Neo4j** sync with **batched Cypher** and **indexes** for query optimization (viva talking points)
- **Natural-language explanations** via (optional) **local Ollama LLM**, or **Gemini API**, or **deterministic local templates**
- Modern “liquid glass” animated UI for project demos

## Tech Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS
- Framer Motion (animations)
- Recharts (graphs and pie charts)
- Optional: **Ollama** (local LLM, HTTP API)
- Optional: Gemini API (`@google/generative-ai`)
- Optional: **Neo4j** + `neo4j-driver`

## ML vs graph vs LLM (for your viva)

| Piece | What it is | Where |
|-------|------------|--------|
| **Heuristic detector** | Rule engine; flags candidates | `src/lib/anomalyDetector.ts` |
| **Logistic regression** | `P(anomaly)` from 6 interpretable features | `src/lib/mlFeatures.ts`, weights `src/data/lr_weights.json` |
| **Entity graph + GNN-style model** | Co-occurrence graph; 2× mean-neighbor + ReLU + readout (GCN-like, fixed weights for demo) | `src/lib/graph/buildEntityGraph.ts`, `src/lib/graph/simpleGnn.ts`, `src/lib/graph/attachGraphPipeline.ts` |
| **Neo4j** | Same events loaded with `UNWIND` + indexes | `src/lib/neo4j/syncAuditGraph.ts` |
| **Local LLM** | Task-scoped explanations only (system prompt) | `src/lib/ollamaExplain.ts` + Ollama |
| **Cloud LLM** | Optional Gemini | `src/app/api/analyze/route.ts` |

> **Note:** The graph module is an **interpretable prototype** of message passing (not a trained PyTorch GNN). You can describe extensions: learn `W` with supervision, or export the graph to PyG/DGL for full training.

## Explanation providers (`EXPLAIN_PROVIDER`)

Set in `.env.local` (or your host env). Default is **`local`** (fast, no extra software).

| Value | Behavior |
|-------|----------|
| `local` | Rules + logistic regression + **template** explanations (default) |
| `ollama` | Calls **Ollama** on your PC; falls back to templates if Ollama is down |
| `gemini` | Uses Gemini when `GEMINI_API_KEY` (or key file) is set; else templates |
| `auto` | Tries Ollama, then Gemini, then templates |

Example `.env.local`:

```env
# Local LLM (no Google key)
EXPLAIN_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=llama3.2
OLLAMA_TIMEOUT_MS=180000

# Or templates + ML only (default if unset)
# EXPLAIN_PROVIDER=local
```

### Install Ollama (local LLM)

1. Install [Ollama](https://ollama.com/) for Windows.
2. Pull a small model (example):

   ```bash
   ollama pull llama3.2
   ```

3. Ensure Ollama is running (tray app / service).
4. Set `EXPLAIN_PROVIDER=ollama` and match `OLLAMA_MODEL` to the model you pulled.

## Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Neo4j (optional graph database)

Use **Neo4j 5+** (Desktop or server). Each analyze run can sync the same mock logs into labels `GuardianEvent`, `GuardianActor`, `GuardianService`, `GuardianResource` with relationships `INVOKED`, `ON_SERVICE`, `ON_RESOURCE`.

Add to `.env.local`:

```env
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_password
```

If `NEO4J_URI` or `NEO4J_PASSWORD` is missing, the app skips Neo4j and still returns the in-memory graph + GNN scores.

**Optimization (for reports):** the server uses one parameterized `UNWIND $rows` batch instead of one query per log, creates secondary indexes on merge keys, and documents using `PROFILE` in Neo4j Browser for explain plans.

## Gemini API (optional)

Use the dedicated file:

`config/gemini-api-key.local.txt`

Paste your key on the first non-comment line, or set `GEMINI_API_KEY` in `.env.local`.

```env
GEMINI_MODEL=gemini-2.0-flash
```

## Mock Data

Mock logs are generated in:

`src/data/mockCloudLogs.ts`

## API Endpoint

`POST /api/analyze`

Body:

```json
{ "cloud": "aws" }
```

Response includes:
- `graph`: entity node/edge counts, GNN layer count, Neo4j sync status + optimization notes
- `mlModelId`, per-row `mlRiskProbability`, per-row `gnnRiskScore` (%)
- `explainEngine`: `ollama` | `gemini` | `local`
- `aiExplanation` and `explainSource` per anomaly

## Presentation Tips

- Explain **three signals**: rules, **tabular ML** (logistic regression), **graph pooling** (GNN-style risk on actor/service/resource neighborhood).
- Open the **Graph & Neo4j** tab after a scan to show counts and index/UNWIND optimization bullets.
- Show `lr_weights.json` as “weights replaceable after offline training (e.g. scikit-learn).”
- Highlight that production would stream real audit logs (CloudTrail, GCP Audit Logs, Azure Activity Logs).
