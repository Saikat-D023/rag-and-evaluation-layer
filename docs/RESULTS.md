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
