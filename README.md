# Ragatouille

Multi-tenant RAG app with a built-in evaluation layer. Upload PDF, Word or text files, then chat with them. Every answer shows how it was found (keyword search, meaning search, rank fusion) and cites the exact passages it used.

**Live:** https://rag-and-evaluation-layer-web.vercel.app/

## Features

- **Hybrid retrieval:** Postgres full-text search and pgvector similarity run in parallel over every chunk, then merge with Reciprocal Rank Fusion (k=60).
- **Visible pipeline:** uploads show each step (extract, chunk, embed, save) with progress, and answers show each search step with real counts and timings.
- **Inline citations:** answers cite `[1]`, `[2]`. Clicking a citation opens the Sources panel with the passage, its similarity score, and which search found it.
- **Question scope:** tick files to ask about only those documents. A new upload is added to the scope automatically.
- **Keyword graph:** a term co-occurrence graph for any document. It is not semantic and uses no AI or LLM. It opens in a side panel that can be maximized.
- **Private by default:** every query is scoped to the signed-in user. Guests get their own temporary ID, and their data is deleted on sign-out or after 24 h idle.
- **Bring your own key:** chat runs on OpenRouter's free models. Users can add their own OpenRouter key to use their own quota.
- **Evaluation:** a FreshStack-style nugget eval compares vector-only and hybrid retrieval and scores answer faithfulness with an LLM judge.

## Architecture

![One query, end to end](apps/web/public/architecture.png)

1. **Answering:** the question goes to keyword search and meaning search at the same time. RRF merges the two rankings, and the top 3 chunks go to the model, which answers with citations.
2. **Eval:** each reference answer is split into facts ("nuggets"). An LLM judge checks which retrieved chunk supports which fact, using exactly the chunks the model saw. That produces coverage, α-nDCG, answer-fact recall and faithfulness.

The same page is in the app at `/docs`.

| Part | Model / tech |
|---|---|
| Embeddings | OpenAI `text-embedding-3-small` (1536 dims), server key only |
| Chat | OpenRouter free models (`nvidia/nemotron-3.5-super-vl:free` + 2 fallbacks), or the user's own OpenRouter key |
| Eval answers / judge | `gpt-4o-mini` / `gpt-4o` |
| Storage and search | Supabase Postgres + pgvector (HNSW cosine) + generated `tsvector` (GIN) |
| App | Next.js App Router, Drizzle ORM, Supabase Auth, Turborepo |

## Metrics

All numbers below were measured. The full methodology and reproduce commands are in [docs/RESULTS.md](docs/RESULTS.md), and every eval run is in [docs/evals/](docs/evals/).

### Retrieval and answer quality

Setup: 33 test cases on the sample document (20 single-fact, 5 multi-fact, 5 out-of-scope, 3 follow-ups), ranked over a 444-chunk corpus with 437 distractor chunks. The judge is `gpt-4o`. Run: `EVAL_LABEL=<label> pnpm evaluate`.

| Metric | Vector only | Hybrid (RRF) |
|---|---|---|
| Coverage@5 (facts found in top 5) | 0.982 | **1.000** |
| Recall@5 | 0.935 | **0.952** |
| α-nDCG@10 (ranking quality, repeats penalized) | 0.942 | **0.960** |
| Correctness (answerable) | 82.1% (23/28) | **85.7%** (24/28) |
| Faithfulness (claims backed by the retrieved chunks) | 68.8% (22/32) | **75.0%** (24/32) |
| False refusals | 0% | 0% |
| Retrieve + answer p50 / p95 | 2.6 s / 6.3 s | 2.7 s / 5.7 s |

Source: `docs/evals/step5-judge-audit.md`. Differences under about 3 cases (~10 points) are within run-to-run noise.

How the pipeline improved, step by step (same 33 cases):

| Change | Retrieval hit | Multi-fact complete | Correctness | Faithfulness |
|---|---|---|---|---|
| Baseline, judged through the live API | 96.4% | 40.0% | 92.9%* | 60.6% |
| 1. Answer and judge share one retrieval | 96.4% | 40.0% | 78.6% | 68.8% |
| 2. Sentence/paragraph chunking, 1-sentence overlap | 96.4% | 100%† | 78.6% | 77.4% |
| 3. Hybrid: vector + full-text with RRF | **100%** | 80.0% | 82.1% | 71.9% |

\* Graded by a different judge through the live API, so it can't be compared directly with the later rows. † After rechunking, most multi-fact cases fit inside one chunk, so this row measures something slightly different.

Known weak spot: out-of-scope refusal is 20% (1/5). This comes from the answer prompt, not retrieval.

### Database at scale

A local copy of the production schema with 50,000 real embedded chunks across 100 workspaces of Zipf-distributed size, 500 held-out queries. Source: `docs/benchmarks/`.

| Metric | Result |
|---|---|
| Vector search p50, large workspaces (1.9k–9.7k chunks) | 1.3 ms |
| Vector search p50, small workspaces (~100 chunks) | 11.7 ms |
| Vector search p95, all workspaces | 16.9 ms |
| Recall@3 vs exact search | 100% |
| Live production search round trip p50 / p95 | 226 ms / 399 ms |

### Live pipeline timings

One local run against the hosted Supabase project. These are single observations, not a benchmark.

| Step | Time |
|---|---|
| Embed 2 chunks (upload) | 0.8 s |
| Save chunks | 1.0 s |
| Keyword search | 0.2–0.5 s |
| Meaning search (embed question + vector search) | 1.4–1.9 s |
| RRF merge | < 1 ms |
| Model time to first token | 3.7–4.7 s |

### Security

Measured with `pnpm security-probe` against the live project, using the public browser key the way any visitor could.

| Metric | Before | After |
|---|---|---|
| Rows readable with the public key | 29 | **0** |
| Search functions callable with the public key | 2 of 2 | **0 of 2** |
| Tables with row-level security | 0 of 6 | **6 of 6** |

## Getting started

Requirements: Node 18+, pnpm 9, and a Supabase project with `pgvector` enabled.

```bash
pnpm install
cd apps/web && pnpm exec drizzle-kit migrate && cd ../..
pnpm dev                     # http://localhost:3000
```

Put these in `.env` at the repo root and in `apps/web/.env.local`:

```env
OPENAI_API_KEY=              # embeddings only
OPENROUTER_API_KEY=          # shared key for the free chat models
SUPABASE_URL=                # or NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=                # Postgres connection string for Drizzle
CRON_SECRET=                 # protects the daily guest-cleanup cron
```

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` | Run or build the web app |
| `pnpm typecheck` / `pnpm lint` | Type and lint checks (CI runs both plus build) |
| `EVAL_LABEL=<label> pnpm evaluate` | Run the eval and write `docs/evals/<label>.md` |
| `pnpm ingest` | Ingest `data/raw/*.txt` |
| `pnpm chat` | Terminal chatbot |
| `pnpm security-probe` | Check what the public key can read |

## Limits

- **Uploads:** at most 10 MB or 150,000 extracted characters per file. Guests get 3 uploads, 200 chunks and 20 messages.
- **Free tier:** when the shared OpenRouter quota or the embedding budget runs out, users see "Free limit is over". Adding your own OpenRouter key in Settings lifts the chat limit.

## Project structure

```
packages/rag-core/   chunking, embeddings, hybrid retrieval, keyword graph
apps/web/            Next.js app: API routes, dashboard, /docs, Drizzle schema + migrations
scripts/             eval, ingest, re-embed, benchmarks, security probe
data/                sample docs, distractors, golden Q&A dataset with nuggets
docs/                RESULTS.md, eval reports, benchmarks, feature checklist
```

## License

MIT
