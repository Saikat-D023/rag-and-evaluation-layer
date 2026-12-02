import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { createHash, randomBytes } from "crypto";
import {
  type ChatHistoryMessage,
  generateAnswer,
  processTextIntoChunks,
  retrieveHybrid,
  supabase,
  syncChunksWithEmbeddings,
} from "../packages/rag-core";

const ROOT = path.join(__dirname, "..");
for (const f of ["apps/web/.env.local", ".env.local", ".env"])
  dotenv.config({ path: path.join(ROOT, f), quiet: true });

const LABEL = process.argv[2] || process.env.EVAL_LABEL || "run";
const EVAL_EMAIL = "eval-runner@example.com";
const SAMPLE_SOURCE = "sample1.txt";
const JUDGE_MODEL = "gpt-4o";
const JUDGE_PROMPT_VERSION = "v1";
const JUDGE_MIN_GAP_MS = 0;
const CACHE_PATH = path.join(ROOT, ".cache", "eval", "judge-cache.json");

type Case = {
  id: string;
  type: "single" | "multi" | "out_of_scope" | "follow_up";
  question: string;
  first?: string;
  ground_truth: string;
  expected_chunks: number[];
};
type RetrievedChunk = {
  id: string;
  content: string;
  metadata?: { source?: string; chunkIndex?: number };
};
type Turn = { answer: string; chunks: RetrievedChunk[]; totalMs: number };
type Verdict = {
  refused: boolean;
  faithful: boolean;
  correct: boolean;
  reason: string;
};
type Row = {
  id: string;
  type: Case["type"];
  question: string;
  answer: string;
  retrieved: number[];
  hit: boolean | null;
  fullHit: boolean | null;
  verdict: Verdict | null;
  totalMs: number;
};

const cache: Record<string, Verdict> = fs.existsSync(CACHE_PATH)
  ? JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"))
  : {};
let lastJudgeAt = 0;
let judgeCalls = 0;

async function ensureEvalUser(): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const existing = data.users.find((u) => u.email === EVAL_EMAIL);
    if (existing) return existing.id;
    if (data.users.length < 1000) break;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email: EVAL_EMAIL,
    password: randomBytes(24).toString("base64url"),
    email_confirm: true,
    user_metadata: { full_name: "Eval Runner" },
  });
  if (error || !data.user)
    throw error ?? new Error("createUser returned no user");
  return data.user.id;
}

async function ensureSampleDocument(userId: string) {
  const { count, error } = await supabase
    .from("documents")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("metadata->>source", SAMPLE_SOURCE);
  if (error) throw error;
  if (count) return;
  const text = fs.readFileSync(
    path.join(ROOT, "data", "raw", SAMPLE_SOURCE),
    "utf8",
  );
  await syncChunksWithEmbeddings(
    processTextIntoChunks(text, SAMPLE_SOURCE),
    userId,
  );
}

async function runTurn(
  userId: string,
  question: string,
  history: ChatHistoryMessage[] = [],
): Promise<Turn> {
  const start = performance.now();
  const chunks = (await retrieveHybrid(
    question,
    3,
    userId,
  )) as RetrievedChunk[];
  const answer = await generateAnswer(question, chunks, undefined, history);
  return { answer, chunks, totalMs: performance.now() - start };
}

const JUDGE_SYSTEM = `You grade answers from a question-answering assistant that must answer only from a user's documents.
You get the QUESTION (with any earlier turn), the CONTEXT chunks the assistant retrieved, the REFERENCE answer, and the assistant's ANSWER.
Return only a JSON object: {"refused": boolean, "faithful": boolean, "correct": boolean, "reason": string}
- refused: true if the ANSWER declines or says the documents do not contain the information, without asserting an answer.
- faithful: true if every factual claim in the ANSWER is supported by the CONTEXT. Claims taken from general knowledge that are not in the CONTEXT make it false, even if they are true in the real world. A refusal that asserts no facts is faithful.
- correct: if the REFERENCE starts with "REFUSE", correct equals refused. Otherwise correct is true when the ANSWER conveys the key facts of the REFERENCE without contradicting it; extra supported detail is fine.
- reason: one sentence explaining any field that is false, or "ok".`;

async function judgeAnswer(
  c: Case,
  answer: string,
  context: string[],
): Promise<Verdict | null> {
  const user = [
    c.first ? `EARLIER TURN: ${c.first}` : "",
    `QUESTION: ${c.question}`,
    `CONTEXT:\n${context.length ? context.map((t, i) => `[${i + 1}] ${t}`).join("\n\n") : "(none retrieved)"}`,
    `REFERENCE: ${c.ground_truth}`,
    `ANSWER: ${answer}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const key = createHash("sha256")
    .update([JUDGE_MODEL, JUDGE_PROMPT_VERSION, user].join("\u0000"))
    .digest("hex");
  if (cache[key]) return cache[key];

  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastJudgeAt + JUDGE_MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastJudgeAt = Date.now();
    try {
      judgeCalls++;
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: JUDGE_MODEL,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: JUDGE_SYSTEM },
            { role: "user", content: user },
          ],
        }),
      });
      if (!res.ok) {
        throw Object.assign(new Error(await res.text()), {
          status: res.status,
        });
      }
      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const text = (body.choices?.[0]?.message?.content ?? "").replace(
        /<think>[\s\S]*?<\/think>/g,
        "",
      );
      const json = text.match(/\{[\s\S]*\}/)?.[0];
      if (!json)
        throw new Error(`judge returned no JSON: ${text.slice(0, 200)}`);
      const v = JSON.parse(json) as Verdict;
      if (
        typeof v.refused !== "boolean" ||
        typeof v.faithful !== "boolean" ||
        typeof v.correct !== "boolean"
      ) {
        throw new Error(`judge JSON missing fields: ${json.slice(0, 200)}`);
      }
      cache[key] = v;
      fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
      fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 1));
      return v;
    } catch (err) {
      const status = (err as { status?: number }).status;
      console.warn(
        `  judge attempt ${attempt + 1} failed for ${c.id}: ${status ?? ""} ${(err as Error).message.slice(0, 160)}`,
      );
      await new Promise((r) => setTimeout(r, status === 429 ? 30000 : 5000));
    }
  }
  return null;
}

const pct = (xs: number[], p: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
};
const rate = (rows: Row[], f: (r: Row) => boolean | null | undefined) => {
  const judged = rows.filter((r) => f(r) !== null && f(r) !== undefined);
  return {
    pass: judged.filter((r) => f(r) === true).length,
    of: judged.length,
  };
};
const fmt = ({ pass, of }: { pass: number; of: number }) =>
  of ? `${((100 * pass) / of).toFixed(1)}% (${pass}/${of})` : "n/a";

async function main() {
  if (!process.env.OPENAI_API_KEY)
    throw new Error("OPENAI_API_KEY is not set");
  const cases = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "data", "golden-dataset", "qa-pairs.json"),
      "utf8",
    ),
  ) as Case[];
  const userId = await ensureEvalUser();
  await ensureSampleDocument(userId);
  console.log(
    `Eval "${LABEL}": ${cases.length} cases in-process (retrieveHybrid k=3 -> generateAnswer), judge ${JUDGE_MODEL}`,
  );

  const rows: Row[] = [];
  for (const c of cases) {
    let turn: Turn;
    if (c.type === "follow_up") {
      const first = await runTurn(userId, c.first!);
      turn = await runTurn(userId, c.question, [
        { role: "user", content: c.first! },
        { role: "assistant", content: first.answer },
      ]);
    } else {
      turn = await runTurn(userId, c.question);
    }
    const retrieved = turn.chunks
      .filter((x) => x.metadata?.source === SAMPLE_SOURCE)
      .map((x) => x.metadata?.chunkIndex ?? -1);
    const answerable = c.type !== "out_of_scope";
    const context = turn.chunks.map((x) => x.content);
    const verdict = await judgeAnswer(c, turn.answer, context);
    const row: Row = {
      id: c.id,
      type: c.type,
      question: c.question,
      answer: turn.answer,
      retrieved,
      hit: answerable
        ? c.expected_chunks.some((i) => retrieved.includes(i))
        : null,
      fullHit:
        c.type === "multi"
          ? c.expected_chunks.every((i) => retrieved.includes(i))
          : null,
      verdict,
      totalMs: Math.round(turn.totalMs),
    };
    rows.push(row);
    console.log(
      `${c.id} hit=${row.hit ?? "-"} refused=${verdict?.refused ?? "?"} faithful=${verdict?.faithful ?? "?"} correct=${verdict?.correct ?? "?"} ${row.totalMs}ms`,
    );
  }

  const answerableRows = rows.filter((r) => r.type !== "out_of_scope");
  const oos = rows.filter((r) => r.type === "out_of_scope");
  const metrics = {
    retrieval_hit: rate(answerableRows, (r) => r.hit),
    retrieval_full_multi: rate(
      rows.filter((r) => r.type === "multi"),
      (r) => r.fullHit,
    ),
    correctness: rate(answerableRows, (r) => r.verdict?.correct ?? null),
    faithfulness: rate(
      rows.filter((r) => r.verdict && !r.verdict.refused),
      (r) => r.verdict?.faithful ?? null,
    ),
    refusal_out_of_scope: rate(oos, (r) => r.verdict?.refused ?? null),
    false_refusal_answerable: rate(
      answerableRows,
      (r) => r.verdict?.refused ?? null,
    ),
    total_p50_ms: pct(
      rows.map((r) => r.totalMs),
      50,
    ),
    total_p95_ms: pct(
      rows.map((r) => r.totalMs),
      95,
    ),
    unjudged: rows.filter((r) => !r.verdict).length,
    judge_calls_made: judgeCalls,
  };

  const runAt = new Date().toISOString();
  const report = [
    `# Eval: ${LABEL}`,
    "",
    `Run ${runAt}, in-process: \`retrieveHybrid\` (k=3) then \`generateAnswer\` on the same chunks, which the judge also grades against. ${cases.length} cases on \`${SAMPLE_SOURCE}\` (20 single-chunk, 5 multi-chunk, 5 out-of-scope, 3 follow-ups). Judge: \`${JUDGE_MODEL}\` (prompt ${JUDGE_PROMPT_VERSION}). Reproduce: \`pnpm exec tsx scripts/run-eval.ts ${LABEL}\`.`,
    "",
    "| Metric | Result |",
    "|---|---|",
    `| Retrieval hit (an expected chunk retrieved, answerable cases) | ${fmt(metrics.retrieval_hit)} |`,
    `| Retrieval complete (all expected chunks, multi-chunk cases) | ${fmt(metrics.retrieval_full_multi)} |`,
    `| Correctness (answerable cases) | ${fmt(metrics.correctness)} |`,
    `| Faithfulness (every claim supported by retrieved chunks, non-refusals) | ${fmt(metrics.faithfulness)} |`,
    `| Refusal on out-of-scope questions | ${fmt(metrics.refusal_out_of_scope)} |`,
    `| False refusal on answerable questions | ${fmt(metrics.false_refusal_answerable)} |`,
    `| Retrieve + answer p50 / p95 | ${metrics.total_p50_ms} ms / ${metrics.total_p95_ms} ms |`,
    `| Unjudged cases | ${metrics.unjudged} |`,
    "",
    "## Failures",
    "",
    ...rows
      .filter(
        (r) =>
          !r.verdict ||
          !r.verdict.correct ||
          !r.verdict.faithful ||
          r.hit === false,
      )
      .map(
        (r) =>
          `- **${r.id}** (${r.type}) ${r.question}\n  - retrieved chunks: [${r.retrieved.join(", ")}]${r.hit === false ? " (missed)" : ""}\n  - answer: ${r.answer.replace(/\s+/g, " ").slice(0, 300)}\n  - judge: ${r.verdict ? `refused=${r.verdict.refused} faithful=${r.verdict.faithful} correct=${r.verdict.correct}: ${r.verdict.reason}` : "unjudged"}`,
      ),
    "",
  ].join("\n");

  const outDir = path.join(ROOT, "docs", "evals");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${LABEL}.md`), report);
  fs.writeFileSync(path.join(outDir, "latest.md"), report);

  const { error } = await supabase.from("evaluation_runs").insert({
    user_id: userId,
    pipeline_config: {
      label: LABEL,
      mode: "in-process",
      retriever: "hybrid-bm25-rerank",
      k: 3,
      judge: JUDGE_MODEL,
      judge_prompt: JUDGE_PROMPT_VERSION,
      cases: cases.length,
    },
    metrics,
    per_question: rows,
  });
  if (error)
    console.error("Could not save evaluation_runs row:", error.message);

  console.log(`\n${report.split("## Failures")[0]}`);
  console.log(`Report: docs/evals/${LABEL}.md`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
