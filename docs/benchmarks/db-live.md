# Live Supabase search latency

Round trip from a dev machine to the production `match_documents` RPC through supabase-js (service role), owner = eval Workspace. Includes network latency, so compare runs from the same machine only.

| Label | Run at | Calls | Round trip p50 | Round trip p95 |
|---|---|---|---|---|
| before | 2026-12-01T12:23:41.963Z | 30 | 226 ms | 399 ms |
