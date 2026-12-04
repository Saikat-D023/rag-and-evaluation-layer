# Feature map

This lists what the product does from the user's side. The `verifier` agent works through every row.
Add a row when a feature ships, and delete the row when the feature is removed.

## Setup for every web row

1. `pnpm install`, then `pnpm dev` (the web app runs on `http://localhost:3000`).
2. Put a throwaway test account in your shell: `export E=verifier+$(date +%s)@example.com P='Test-pass-123'`
3. Sign up and log in to get a cookie jar (auth is Supabase cookie sessions, not bearer tokens):
   ```bash
   curl -s -XPOST localhost:3000/api/signup -H 'content-type: application/json' -d "{\"email\":\"$E\",\"password\":\"$P\",\"fullName\":\"Verifier\"}"
   curl -s -c /tmp/jar -XPOST localhost:3000/api/login -H 'content-type: application/json' -d "{\"email\":\"$E\",\"password\":\"$P\"}"
   ```
   Every authenticated call below uses `-b /tmp/jar`.
4. A new account has no BYOK key. Embeddings and chat use `OPENROUTER_API_KEY` from `.env`; chat falls back to `gpt-4o-mini` (BYOK key, else `OPENAI_API_KEY`) only when every free model fails.

## Web API

| Feature | How to exercise it | Expected |
|---|---|---|
| Sign up | the signup `curl` in setup | 200, `{"message":"Signup successful!","user":{...}}`. A `profiles` row exists for `user.id` |
| Sign up, duplicate email | run the same signup again | 400, `{"error":"..."}` (already registered) |
| Log in | the login `curl` in setup | 200, body has `user.id`, `/tmp/jar` holds `sb-*-auth-token` cookies |
| Log in, bad password | login with `"password":"wrong"` | 401, `{"error":"Invalid credentials"}` |
| Ingest a document | `printf 'The capital of Zubrowka is Lutz. Its river is the Neeb.' > /tmp/z.txt; curl -s -b /tmp/jar -F file=@/tmp/z.txt localhost:3000/api/ingest` | 200, `{"success":true,"message":"Successfully indexed 1 chunks."}` |
| Ingest PDF / DOCX | same command with a small `.pdf` or `.docx` | 200, chunk count > 0 |
| Ingest, no file | `curl -s -b /tmp/jar -XPOST localhost:3000/api/ingest -F x=1` | 400, `{"error":"No file provided"}` |
| Ingest, no auth | ingest command without `-b /tmp/jar` | 401, `{"error":"Unauthorized"}`, nothing written to `documents` |
| List documents | `curl -s -b /tmp/jar localhost:3000/api/documents` | 200, `[{"source":"z.txt","chunkCount":1}]` |
| Storage usage | `curl -s -b /tmp/jar localhost:3000/api/storage` | 200, `totalChunks` matches the sum of `chunkCount`, `maxChunks:10000` |
| Chat grounded in docs | `curl -sN -b /tmp/jar -XPOST localhost:3000/api/chat -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"What is the capital of Zubrowka?"}]}'` | Line 1 is `metadata:{"citations":[{"source":"z.txt",...}],"sessionId":"<uuid>"}`, then a blank line, then streamed text mentioning **Lutz** |
| Chat with no matching context | a chat about something unrelated to any upload | still streams an answer (general-knowledge fallback), `citations` is `[]` |
| Chat, no auth | chat command without the jar | 401 |
| Chat history persisted | `curl -s -b /tmp/jar localhost:3000/api/sessions/<sessionId>/messages` using the id from the chat preamble | 200, the user message and the full assistant message in order, assistant `metadata.citations` set |
| Continue a session | chat again with `"sessionId":"<sessionId>"` in the body | the same `sessionId` in the preamble, 4 messages in history |
| List / create sessions | `curl -s -b /tmp/jar localhost:3000/api/sessions` and `curl -s -b /tmp/jar -XPOST localhost:3000/api/sessions -H 'content-type: application/json' -d '{"title":"t"}'` | GET returns sessions newest first. POST returns 200 with the new row |
| Session isolation | log in as a second test user and GET the first user's `/api/sessions/<sessionId>/messages` | 404, `Session not found or unauthorized` |
| Retrieval isolation | the second user asks the Zubrowka question | `citations` is `[]` (never sees user 1's chunks) |
| BYOK key rules | POST `{"apiKey":"sk-proj-..."}`, then a fake `sk-or-v1-000…` key | 400 "Only OpenRouter keys are supported…", then 400 "OpenRouter rejected this key." A real `sk-or-` key returns 200 `{"hasKey":true,"last4":"…"}`, and GET then returns only `last4`. Saving `""` clears it |
| Limit hit | chat while the OpenRouter free quota is exhausted | the `error:` frame and the UI both say exactly `Free limit is over`, and there is no gpt-4o-mini fallback |
| Too-large upload | ingest a .txt over 150k characters | 413 with the fixed "This doc is too large…" message, and no OpenAI call is made |
| BYOK invalid input | POST `{"apiKey":123}` | 400, `Invalid API Key format` |

## Guest mode

Needs "Allow anonymous sign-ins" on in Supabase (Authentication → Sign In / Providers). Use a separate jar: `rm -f /tmp/gjar`.

| Feature | How to exercise it | Expected |
|---|---|---|
| Start guest | `curl -s -c /tmp/gjar -XPOST localhost:3000/api/guest/start` | 200, `{"userId":"...","sampleChunks":7}`, `/tmp/gjar` holds `sb-*-auth-token` cookies |
| Sample Document seeded | `curl -s -b /tmp/gjar localhost:3000/api/documents` | `[{"source":"What-is-RAG.txt","chunkCount":7}]` |
| Guest chat answers from the Sample Document | `curl -sN -b /tmp/gjar -XPOST localhost:3000/api/chat -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"Which vector databases are given as examples?"}]}'` | 200. First line `metadata:{...}` has citations with source `What-is-RAG.txt` and `"model"` set to one of the free models in `FREE_MODELS` (`apps/web/utils/guest.ts`), or `"gpt-4o-mini"` when every free model is rate-limited. Answer names Pinecone, Weaviate, FAISS |
| Two guests are isolated | start a second guest in `/tmp/gjar2`, list its documents, and chat | each guest sees only its own 7 chunks. Citation ids start with that guest's own user id |
| Guest can't save a key | `curl -s -b /tmp/gjar -XPOST localhost:3000/api/user/key -H 'content-type: application/json' -d '{"apiKey":"sk-x"}'` | 403 |
| Guest message limit | send 20 chat messages, then a 21st | the 21st returns 429 `Guest limit reached: 20 messages...` |
| Guest upload limit | upload 3 small txt files, then a 4th | the 4th returns 429 `Guest limit reached: 3 uploads...` |
| End guest | `curl -s -b /tmp/gjar -XPOST localhost:3000/api/guest/end`, then `curl -s -b /tmp/gjar localhost:3000/api/documents` | `{"deleted":true}`, then 401. The guest's `auth.users`, `profiles`, `documents` and chat rows are gone |
| End guest, not a guest | call `/api/guest/end` with a Member's `/tmp/jar` | 403, and the Member is untouched |
| Daily cron, no secret | `curl -s localhost:3000/api/cron/daily` | 401 |
| Daily cron sweeps idle guests | with `CRON_SECRET` set: `curl -s -H "authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/daily` | 200, `{"deletedGuests":N}`. Only anonymous users idle for 24 h or more are deleted |

## UI (browser)

| Feature | How to exercise it | Expected |
|---|---|---|
| Landing / signup / login pages | open `/`, `/signup`, `/login` | they render with no console errors. Signup redirects to the dashboard, and so does login |
| Dashboard chat | `/dashboard`: upload a file, ask about it | the document appears in the list, the answer streams in, and citations show the source file |
| History reload | refresh the dashboard, pick the earlier session | the earlier messages are restored |
| Guest entry points | signed out: `/` hero "Try as guest", `/login` "Continue as guest", and the dashboard's sign-in prompt "Continue as Guest" | each lands on `/dashboard` as a guest, with `What-is-RAG.txt` in Documents and "GUEST" in the header. No API-key prompt on chat or upload |
| Guest sign out | as a guest, click Sign Out | returns to `/`. Starting a new guest gives a fresh Workspace (old chats gone) |
| Landing page sections | open `/` | no Pricing section or nav/footer link, no "Powering 2,000+ ecosystems" strip, no demo GIF. Features, How it works and Book Demo remain |

## Scripts and eval (no server needed, uses `.env`)

| Feature | How to exercise it | Expected |
|---|---|---|
| Bulk ingest | `pnpm ingest` | prints `Ingestion complete`. Rows for `data/raw/*.txt` appear in `documents` |
| Raw vector search | `pnpm test-rag` | prints `--- Top Results ---` and up to 2 results with a similarity percentage |
| Terminal chat | `pnpm chat`, ask a question about `data/raw`, then `exit` | prints `Answer: ...` grounded in the docs |
| Retrieval + answer eval | `EVAL_LABEL=<label> pnpm evaluate` | re-ingests `sample1.txt` (plus any missing distractors) for `eval-runner@example.com`. Prints one line per case for `vector` and `hybrid-rrf`, then a comparison table (Coverage@5/@10, Recall@5/@10, alpha-nDCG@10, answer nugget recall, faithfulness). Writes `docs/evals/<label>.md` and one `evaluation_runs` row per config |
| Nugget build (one-time) | `pnpm exec tsx scripts/build-nuggets.ts` | adds `nuggets` to answerable cases in `qa-pairs.json` that lack them; with all present it changes nothing |
