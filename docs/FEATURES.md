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
4. A new account has no BYOK key, so it falls back to `OPENAI_API_KEY` from `.env`.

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
| BYOK key set / get | `curl -s -b /tmp/jar -XPOST localhost:3000/api/user/key -H 'content-type: application/json' -d '{"apiKey":"sk-test"}'`, then `curl -s -b /tmp/jar localhost:3000/api/user/key` | `{"success":true}`, then `{"apiKey":"sk-test"}` |
| BYOK key used | with the bogus `sk-test` saved, run the chat command | fails with an OpenAI auth error (proves the user key overrides the env key). Reset with a real key or `""` afterwards |
| BYOK invalid input | POST `{"apiKey":123}` | 400, `Invalid API Key format` |

## UI (browser)

| Feature | How to exercise it | Expected |
|---|---|---|
| Landing / signup / login pages | open `/`, `/signup`, `/login` | they render with no console errors. Signup redirects to the dashboard, and so does login |
| Dashboard chat | `/dashboard`: upload a file, ask about it | the document appears in the list, the answer streams in, and citations show the source file |
| History reload | refresh the dashboard, pick the earlier session | the earlier messages are restored |

## Scripts and eval (no server needed, uses `.env`)

| Feature | How to exercise it | Expected |
|---|---|---|
| Bulk ingest | `pnpm ingest` | prints `Ingestion complete`. Rows for `data/raw/*.txt` appear in `documents` |
| Raw vector search | `pnpm test-rag` | prints `--- Top Results ---` and up to 2 results with a similarity percentage |
| Terminal chat | `pnpm chat`, ask a question about `data/raw`, then `exit` | prints `Answer: ...` grounded in the docs |
| Faithfulness eval | `pnpm evaluate` | per-question output, then `✅ Eval Complete! Average Faithfulness: N%`. A new `evaluation_runs` row with `metrics` and `per_question` |
