# DB benchmark: before

Local Postgres 17.6 + pgvector 0.8.0 (`ragx-bench`), 50,000 real `text-embedding-3-small` chunks from Project Gutenberg books across 100 Workspaces (Zipf sizes: largest 9689, smallest 96). Queries are held-out chunks from each Workspace's own text, run through `match_documents(threshold 0.15, k 3)`. Server-side execution time from `EXPLAIN ANALYZE`, 3 timed runs per query. Recall is against an exact (no-index) search with the same filter. Run: 2026-12-01T12:22:53.928Z.

| Workspace size | Queries | Search p50 | Search p95 | Recall@3 vs exact | Queries with all results |
|---|---|---|---|---|---|
| large (1927-9689 chunks) | 25 | 1.3 ms | 2.5 ms | 100.0% | 100.0% |
| medium (192-209 chunks) | 25 | 14.8 ms | 18.9 ms | 100.0% | 100.0% |
| small (96-105 chunks) | 50 | 11.7 ms | 14.3 ms | 100.0% | 100.0% |
| **all** | 100 | 11.7 ms | 16.9 ms | 100.0% | 100.0% |

| Query | Small Workspace | Large Workspace |
|---|---|---|
| Document list (`/api/documents`), p50 | 7.2 ms | 11.2 ms |
| Storage count (`/api/storage`), p50 | 8.4 ms | 8.8 ms |
| Delete Workspace (cascade from `profiles`), p50 | 11.6 ms | n/a |
