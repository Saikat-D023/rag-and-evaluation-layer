# Results

Every number here was measured, with the command to reproduce it. Resume lines and posts quote this file only.

## 1. Public data exposure (Supabase)

Measured with `pnpm security-probe`: it calls the Supabase REST API with the app's public browser key, the way any visitor could, and counts readable rows and callable search functions.

| Metric | Before (2026-12-01, `14d66c2`) | After (2026-12-01, migration `0001`) |
|---|---|---|
| Role of the key shipped to the browser | `service_role` (full admin) | `anon` |
| Rows readable with the public key | 29 (all profiles, chunks, sessions, messages) | 0 |
| Search functions callable with the public key | 2 of 2 (incl. one with no owner filter) | 0 of 2 (HTTP 401) |
| Open surfaces (probe) | 7 of 9 | 0 of 9 |
| Tables with row-level security | 0 of 6 | 6 of 6 |
| Supabase Security Advisor | 7 errors, 7 warnings | 0 errors, 2 warnings (`vector` in `public`, leaked-password protection; both scheduled) |

What changed: the browser key had been set to the service-role key, so it was rotated to new publishable/secret keys and the legacy keys were disabled. Migration `0001_lockdown_public_access` enabled RLS on every table, revoked public `EXECUTE` on `match_documents` and `handle_new_user`, and pinned their `search_path`.

## 2. Landing page (live site)

Measured with Lighthouse 12, mobile preset, performance only, median of 3 runs:
`npx -y lighthouse@12 https://rag-and-evaluation-layer-web.vercel.app/ --only-categories=performance --output=json --chrome-flags="--headless=new"`

| Metric | Before (2026-12-01, with demo GIF) | After |
|---|---|---|
| Total page weight | 10.2 MB (`demo.gif` alone is 9.84 MB, 96%) | _pending_ |
| Performance score | 86 (runs: 76, 86, 89) | _pending_ |
| Largest Contentful Paint | 3.5 s | _pending_ |
| First Contentful Paint | 0.9 s | _pending_ |
| Total Blocking Time | 247 ms | _pending_ |
| Speed Index | 2.5 s | _pending_ |

The LCP element is the hero paragraph, not the GIF, so removing the GIF should cut page weight sharply, but LCP may barely move.

## 3. Answer quality (eval)

Measured with `scripts/run-eval.ts` against the running web app (`/api/chat`, the same path users hit): 33 cases on the Sample Document (20 single-chunk, 5 multi-chunk, 5 out-of-scope, 3 follow-ups), judged by `nvidia/nemotron-3-ultra-550b-a55b:free` via OpenRouter. Full report per run in `docs/evals/`.

| Metric | Before (2026-12-01, `docs/evals/baseline.md`) | After |
|---|---|---|
| Faithfulness (every claim supported by retrieved chunks) | 60.6% (20/33) | _pending_ |
| Refusal on out-of-scope questions | 0% (0/5) | _pending_ |
| Correctness (answerable questions) | 92.9% (26/28) | _pending_ |
| False refusals (answerable questions) | 0% (0/28) | _pending_ |
| Retrieval hit (answerable) | 96.4% (27/28) | _pending_ |
| Retrieval complete (multi-chunk) | 40.0% (2/5) | _pending_ |
| Time to first token p50 / p95 | 4.4 s / 6.2 s | _pending_ |
| Full answer p50 / p95 | 6.5 s / 9.4 s | _pending_ |

Cost per answer is not in the baseline: the current chat route does not request token usage from OpenAI. It is added with the grounded-answer change.

## 4. Database at scale

Measured with `scripts/bench/db-bench.ts` on a local copy of the production schema (Postgres 17.6 + pgvector 0.8.0, rebuilt from the migrations): 50,000 real `text-embedding-3-small` chunks from Project Gutenberg books across 100 Workspaces of Zipf-distributed size (96 to 9,689 chunks). Queries are 500 held-out chunks from each Workspace's own text. Times are server-side `EXPLAIN ANALYZE`; recall is against an exact search. Reproduce: `prepare`, `load`, then `run <label>` (see `docs/benchmarks/`).

| Metric | Before (2026-12-01, `docs/benchmarks/db-before.md`) | After |
|---|---|---|
| Search p50, small Workspaces (~100 chunks) | 11.7 ms | _pending_ |
| Search p50, medium Workspaces (~200 chunks) | 14.8 ms | _pending_ |
| Search p50, large Workspaces (1.9k-9.7k chunks) | 1.3 ms | _pending_ |
| Search p95, all | 16.9 ms | _pending_ |
| Recall@3 vs exact search, all | 100% | _pending_ |
| Document list query p50 (small / large Workspace) | 7.2 ms / 11.2 ms | _pending_ |
| Storage count query p50 (small / large Workspace) | 8.4 ms / 8.8 ms | _pending_ |
| Delete a Workspace (cascade) p50 | 11.6 ms | _pending_ |
| Live production search round trip p50 / p95 (`docs/benchmarks/db-live.md`) | 226 ms / 399 ms | _pending_ |

Small and medium Workspaces scan the whole table because nothing indexes `user_id`.

## 5. Retrieval and answer quality (in-process pipeline)

Measured with `pnpm evaluate` (label via `EVAL_LABEL`), which runs `scripts/run-eval.ts` in-process: retrieve once, call `generateAnswer` on those chunks, and judge the answer against the same chunks. The same 33 cases on `sample1.txt` are used. Judge: `gpt-4o`, temperature 0. These numbers are not comparable with section 3: that section went through `/api/chat` and was graded by a different judge. Run-to-run noise is about ±1 case (two identical step-1 runs gave correctness 75.0% and 78.6%). Each run is saved in `docs/evals/<label>.md` and as an `evaluation_runs` row.

| Step | Retrieval hit | Retrieval complete (multi) | Correctness | Faithfulness | Out-of-scope refusal | False refusal | Retrieve + answer p50 / p95 |
|---|---|---|---|---|---|---|---|
| 1. Answer and judge share one retrieval (`step1-same-chunks`, 2026-12-02) | 96.4% (27/28) | 40.0% (2/5) | 78.6% (22/28) | 68.8% (22/32) | 20.0% (1/5) | 0.0% (0/28) | 2.7 s / 5.2 s |
| 2. Sentence/paragraph chunks, 800-char cap, 1-sentence overlap (`step2-sentence-chunks`, 2026-12-02) | 96.4% (27/28) | 100.0% (5/5)* | 78.6% (22/28) | 77.4% (24/31) | 40.0% (2/5) | 0.0% (0/28) | 2.4 s / 5.8 s |

\* After step 2 the 7 chunks line up with the 7 paragraphs, so `expected_chunks` was relabelled by paragraph. A fact in a paragraph's last sentence also accepts chunk k+1, which carries that sentence as overlap. Four of the five "multi" cases now fall inside a single chunk, so the "complete" column before and after step 2 measures different things.
| 3. Hybrid = vector + Postgres full-text, fused with RRF k=60 (`step3-hybrid-rrf`, 2026-12-02) | 100.0% (28/28) | 80.0% (4/5) | 82.1% (23/28) | 71.9% (23/32) | 20.0% (1/5) | 0.0% (0/28) | 2.6 s / 6.7 s |

### Step 4: nugget-based retrieval eval, vector-only vs hybrid-RRF (`step4-nuggets-vector-vs-rrf`, 2026-12-02)

This follows the FreshStack method. Each answerable reference answer was split once by `gpt-4o` into 1-4 atomic nuggets, stored in `qa-pairs.json` (`scripts/build-nuggets.ts`). Single-fact answers keep 1 nugget instead of being padded. For each question, one `gpt-4o` call labels every chunk in the pooled top 10 of both configs against all nuggets (binary support), so both configs are scored on the same labels. Retrieval is ranked over a 444-chunk corpus: `sample1.txt` (7 chunks), plus `future-stuff.txt` and 10 public-domain Project Gutenberg excerpts in `data/raw/distractors/` (437 distractor chunks). `expected_chunks` and the hit metrics are gone; they were index labels that broke on re-chunking.

| Metric | vector | hybrid-rrf |
|---|---|---|
| Coverage@5 | 0.982 | 1.000 |
| Coverage@10 | 1.000 | 1.000 |
| Recall@5 | 0.935 | 0.952 |
| Recall@10 | 1.000 | 0.982 |
| alpha-nDCG@10 (alpha=0.5) | 0.942 | 0.960 |
| Answer nugget recall | 1.000 | 1.000 |
| Faithfulness (non-refusals) | 75.0% (24/32) | 75.0% (24/32) |
| Correctness (answerable) | 89.3% (25/28) | 85.7% (24/28) |
| Refusal on out-of-scope | 20.0% (1/5) | 20.0% (1/5) |
| Retrieve + answer p50 / p95 | 2.9 s / 6.0 s | 2.6 s / 6.3 s |

How to read this: hybrid-RRF is slightly ahead on ranking (alpha-nDCG +0.018, Coverage@5 +0.018), but the gaps are one or two questions out of 28 (m03, m04). The distractors are fiction and a medical record, far from the RAG topic, so both retrievers find the relevant chunks almost every time. Separating the two configs would take topically close distractors. Answer nugget recall is saturated: gpt-4o-mini's long answers state every nugget, sometimes from general knowledge (m03 under vector covers 0.50 of the nuggets at @5 but 1.00 in the answer), and the faithfulness column catches that. Faithfulness and out-of-scope refusal are the real weak spots, and both come from the answer prompt, not retrieval.

### Step 5: judge audit (`step5-judge-audit`, 2026-12-02)

Every eval run now writes `docs/evals/<label>-judge-audit.md`: 15 judge decisions, sampled with a fixed seed and stratified so the sample is informative. That is 5 chunk-nugget pairs judged supported, 5 judged unsupported from `sample1.txt` chunks (near misses), and 3 + 2 answer verdicts judged faithful and unfaithful. Each has a blank y/n line for hand-checking. Agreement: _pending hand check of `docs/evals/step5-judge-audit-judge-audit.md`_.

Retrieval numbers for this run match step 4 exactly, because the support labels are cached. Faithfulness for `vector` went from 78.1% to 68.8% across two runs of identical code, because gpt-4o-mini's answers vary even at temperature 0. Treat faithfulness and correctness differences under about 3 cases (~10 points) as noise.
