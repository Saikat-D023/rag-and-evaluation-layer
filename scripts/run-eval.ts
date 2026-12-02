import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { createHash, randomBytes } from "crypto";
import {
  type ChatHistoryMessage,
  type RetrievedChunk,
  generateAnswer,
  processTextIntoChunks,
  retrieveHybrid,
  retrieveRelevantChunks,
  getSupabase,
  syncChunksWithEmbeddings,
} from "../packages/rag-core";

const ROOT = path.join(__dirname, "..");
for (const f of ["apps/web/.env.local", ".env.local", ".env"])
  dotenv.config({ path: path.join(ROOT, f), quiet: true });

const LABEL = process.argv[2] || process.env.EVAL_LABEL || "run";
const EVAL_EMAIL = "eval-runner@example.com";
const RAW = path.join(ROOT, "data", "raw");
const SAMPLE_SOURCE = "sample1.txt";
const DISTRACTOR_FILES = [
  path.join(RAW, "future-stuff.txt"),
  ...fs
    .readdirSync(path.join(RAW, "distractors"))
    .sort()
    .map((f) => path.join(RAW, "distractors", f)),
];
const JUDGE_MODEL = "gpt-4o";
const ANSWER_PROMPT_VERSION = "v2";
const SUPPORT_PROMPT_VERSION = "v1";
const RETRIEVE_K = 10;
const ANSWER_K = 3;
const ALPHA = 0.5;
const CONCURRENCY = 4;
const AUDIT_SEED = "audit-v1";
const CACHE_PATH = path.join(ROOT, ".cache", "eval", "judge-cache.json");

const CONFIGS = {
  vector: (q: string, k: number, userId: string) =>
    retrieveRelevantChunks(q, k, userId) as Promise<RetrievedChunk[]>,
  "hybrid-rrf": (q: string, k: number, userId: string) =>
    retrieveHybrid(q, k, userId),
};
type ConfigName = keyof typeof CONFIGS;
const CONFIG_NAMES = Object.keys(CONFIGS) as ConfigName[];

type Case = {
  id: string;
  type: "single" | "multi" | "out_of_scope" | "follow_up";
  question: string;
  first?: string;
  ground_truth: string;
  nuggets?: string[];
};
type Verdict = {
  refused: boolean;
  faithful: boolean;
  correct: boolean;
  nuggets_covered: number[];
  reason: string;
};
type Support = Record<string, number[]>;
type Retrieval = {
  coverage5: number;
  coverage10: number;
  recall5: number | null;
  recall10: number | null;
  alphaNdcg10: number | null;
};
type Row = {
  id: string;
  type: Case["type"];
  question: string;
  answer: string;
  retrieved: { id: string; source?: string; chunkIndex?: number }[];
  retrieval: Retrieval | null;
  answerNuggetRecall: number | null;
  verdict: Verdict | null;
  totalMs: number;
};
type AnswerDecision = {
  caseId: string;
  config: ConfigName;
  question: string;
  context: string[];
  answer: string;
  verdict: Verdict;
};
type SupportDecision = {
  caseId: string;
  question: string;
  nugget: string;
  chunkId: string;
  chunk: string;
  supported: boolean;
};

const cache: Record<string, unknown> = fs.existsSync(CACHE_PATH)
  ? JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"))
  : {};
let judgeCalls = 0;

async function ensureEvalUser(): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await getSupabase().auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const existing = data.users.find((u) => u.email === EVAL_EMAIL);
    if (existing) return existing.id;
    if (data.users.length < 1000) break;
  }
  const { data, error } = await getSupabase().auth.admin.createUser({
    email: EVAL_EMAIL,
    password: randomBytes(24).toString("base64url"),
    email_confirm: true,
    user_metadata: { full_name: "Eval Runner" },
  });
  if (error || !data.user)
    throw error ?? new Error("createUser returned no user");
  return data.user.id;
}

async function ingestFile(userId: string, file: string) {
  const source = path.basename(file);
  const { error } = await getSupabase()
    .from("documents")
    .delete()
    .eq("user_id", userId)
    .eq("metadata->>source", source);
  if (error) throw error;
  const chunks = processTextIntoChunks(fs.readFileSync(file, "utf8"), source);
  for (let i = 0; i < chunks.length; i += 50)
    await syncChunksWithEmbeddings(chunks.slice(i, i + 50), userId);
}

async function prepareCorpus(userId: string): Promise<number> {
  await ingestFile(userId, path.join(RAW, SAMPLE_SOURCE));
  const { data, error } = await getSupabase()
    .from("documents")
    .select("metadata->>source")
    .eq("user_id", userId);
  if (error) throw error;
  const present = new Set((data as { source: string }[]).map((d) => d.source));
  for (const file of DISTRACTOR_FILES) {
    if (present.has(path.basename(file))) continue;
    console.log(`ingesting distractor ${path.basename(file)}`);
    await ingestFile(userId, file);
  }
  const { count, error: e } = await getSupabase()
    .from("documents")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);
  if (e) throw e;
  return count ?? 0;
}

async function callJudge<T>(
  system: string,
  user: string,
  parse: (raw: unknown) => T,
): Promise<T | null> {
  const key = createHash("sha256")
    .update([JUDGE_MODEL, system, user].join("\u0000"))
    .digest("hex");
  if (key in cache) return parse(cache[key]);
  for (let attempt = 0; attempt < 4; attempt++) {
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
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
      if (!res.ok)
        throw Object.assign(new Error(await res.text()), {
          status: res.status,
        });
      const body = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const raw: unknown = JSON.parse(
        body.choices?.[0]?.message?.content ?? "",
      );
      const parsed = parse(raw);
      cache[key] = raw;
      fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
      fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 1));
      return parsed;
    } catch (err) {
      const status = (err as { status?: number }).status;
      console.warn(
        `  judge attempt ${attempt + 1} failed: ${status ?? ""} ${(err as Error).message.slice(0, 160)}`,
      );
      await new Promise((r) => setTimeout(r, status === 429 ? 20000 : 3000));
    }
  }
  return null;
}

const ANSWER_SYSTEM = `You grade answers from a question-answering assistant that must answer only from a user's documents.
You get the QUESTION (with any earlier turn), the CONTEXT chunks the assistant was given, the REFERENCE answer, numbered reference NUGGETS, and the assistant's ANSWER.
Return only a JSON object: {"refused": boolean, "faithful": boolean, "correct": boolean, "nuggets_covered": number[], "reason": string}
- refused: true if the ANSWER declines or says the documents do not contain the information, without asserting an answer.
- faithful: true if every factual claim in the ANSWER is supported by the CONTEXT. Claims taken from general knowledge that are not in the CONTEXT make it false, even if they are true in the real world. A refusal that asserts no facts is faithful.
- correct: if the REFERENCE starts with "REFUSE", correct equals refused. Otherwise correct is true when the ANSWER conveys the key facts of the REFERENCE without contradicting it; extra supported detail is fine.
- nuggets_covered: the numbers of the NUGGETS whose fact the ANSWER states (paraphrase counts, a contradiction does not). Empty when there are no nuggets.
- reason: one sentence explaining any field that is false, or "ok".`;

const SUPPORT_SYSTEM = `You judge which passages support which facts, for retrieval evaluation.
You get a QUESTION, numbered NUGGETS (atomic facts of the reference answer) and numbered PASSAGES.
A passage supports a nugget only if the passage itself states that fact, so a reader could learn it from the passage alone. Topical overlap or shared words are not support. Judge each passage independently.
Return only JSON: {"passages": [{"passage": number, "nuggets": number[]}]}, with one entry for every passage, in order; "nuggets" lists the nugget numbers that passage supports, or [] if none.`;

const numbered = (xs: string[]) =>
  xs.map((x, i) => `[${i + 1}] ${x}`).join("\n");

const isIntArray = (x: unknown): x is number[] =>
  Array.isArray(x) && x.every((n) => Number.isInteger(n));

const inRange = (xs: number[], n: number) =>
  [...new Set(xs)].filter((i) => i >= 1 && i <= n);

async function judgeAnswer(c: Case, answer: string, context: string[]) {
  const user = [
    c.first ? `EARLIER TURN: ${c.first}` : "",
    `QUESTION: ${c.question}`,
    `CONTEXT:\n${context.length ? numbered(context) : "(none retrieved)"}`,
    `REFERENCE: ${c.ground_truth}`,
    `NUGGETS:\n${c.nuggets?.length ? numbered(c.nuggets) : "(none)"}`,
    `ANSWER: ${answer}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  const n = c.nuggets?.length ?? 0;
  return callJudge(
    `${ANSWER_SYSTEM}\n(${ANSWER_PROMPT_VERSION})`,
    user,
    (raw): Verdict => {
      const v = raw as Verdict;
      if (
        typeof v.refused !== "boolean" ||
        typeof v.faithful !== "boolean" ||
        typeof v.correct !== "boolean" ||
        !isIntArray(v.nuggets_covered)
      )
        throw new Error("answer judge JSON missing fields");
      return { ...v, nuggets_covered: inRange(v.nuggets_covered, n) };
    },
  );
}

async function judgeSupport(
  c: Case,
  pool: RetrievedChunk[],
): Promise<Support | null> {
  const nuggets = c.nuggets!;
  const user = [
    `QUESTION: ${c.first ? `${c.first} / ` : ""}${c.question}`,
    `NUGGETS:\n${numbered(nuggets)}`,
    `PASSAGES:\n${numbered(pool.map((p) => p.content.replace(/\s+/g, " ")))}`,
  ].join("\n\n");
  return callJudge(
    `${SUPPORT_SYSTEM}\n(${SUPPORT_PROMPT_VERSION})`,
    user,
    (raw): Support => {
      const entries = (raw as { passages?: unknown }).passages;
      if (!Array.isArray(entries) || entries.length !== pool.length)
        throw new Error(
          `support judge returned ${JSON.stringify(raw).slice(0, 120)}`,
        );
      const support: Support = {};
      for (const e of entries as { passage: unknown; nuggets: unknown }[]) {
        const chunk =
          typeof e.passage === "number" ? pool[e.passage - 1] : undefined;
        if (!chunk || !isIntArray(e.nuggets))
          throw new Error("support judge entry malformed");
        support[chunk.id] = inRange(e.nuggets, nuggets.length);
      }
      if (Object.keys(support).length !== pool.length)
        throw new Error("support judge skipped passages");
      return support;
    },
  );
}

function retrievalMetrics(
  ranked: string[],
  support: Support,
  nuggetCount: number,
): Retrieval {
  const coverage = (k: number) =>
    new Set(ranked.slice(0, k).flatMap((id) => support[id] ?? [])).size /
    nuggetCount;
  const relevant = Object.keys(support).filter((id) => support[id]!.length > 0);
  const recall = (k: number) =>
    relevant.length
      ? ranked.slice(0, k).filter((id) => relevant.includes(id)).length /
        relevant.length
      : null;
  const gain = (id: string, seen: Map<number, number>) =>
    (support[id] ?? []).reduce(
      (g, n) => g + Math.pow(1 - ALPHA, seen.get(n) ?? 0),
      0,
    );
  const take = (id: string, seen: Map<number, number>) =>
    (support[id] ?? []).forEach((n) => seen.set(n, (seen.get(n) ?? 0) + 1));

  let dcg = 0;
  const seen = new Map<number, number>();
  ranked.slice(0, RETRIEVE_K).forEach((id, r) => {
    dcg += gain(id, seen) / Math.log2(r + 2);
    take(id, seen);
  });

  let idcg = 0;
  const idealSeen = new Map<number, number>();
  const remaining = new Set(relevant);
  for (let r = 0; r < RETRIEVE_K && remaining.size; r++) {
    let best = "";
    let bestGain = 0;
    for (const id of remaining) {
      const g = gain(id, idealSeen);
      if (g > bestGain) [best, bestGain] = [id, g];
    }
    if (!best) break;
    idcg += bestGain / Math.log2(r + 2);
    take(best, idealSeen);
    remaining.delete(best);
  }

  return {
    coverage5: coverage(5),
    coverage10: coverage(10),
    recall5: recall(5),
    recall10: recall(10),
    alphaNdcg10: idcg > 0 ? dcg / idcg : null,
  };
}

async function mapLimit<T, R>(
  xs: T[],
  limit: number,
  f: (x: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await f(xs[i]!);
      }
    }),
  );
  return out;
}

async function evaluateCase(c: Case, userId: string) {
  const ranked = {} as Record<ConfigName, RetrievedChunk[]>;
  const retrieveMs = {} as Record<ConfigName, number>;
  for (const name of CONFIG_NAMES) {
    const t = performance.now();
    ranked[name] = await CONFIGS[name](c.question, RETRIEVE_K, userId);
    retrieveMs[name] = performance.now() - t;
  }
  const pool = [
    ...new Map(
      CONFIG_NAMES.flatMap((n) => ranked[n]).map((x) => [x.id, x]),
    ).values(),
  ];
  const nuggets = c.nuggets ?? [];
  const support = nuggets.length ? await judgeSupport(c, pool) : null;
  const decisions: SupportDecision[] = support
    ? pool.flatMap((chunk) =>
        nuggets.map((nugget, i) => ({
          caseId: c.id,
          question: c.question,
          nugget,
          chunkId: chunk.id,
          chunk: chunk.content,
          supported: support[chunk.id]!.includes(i + 1),
        })),
      )
    : [];

  const rows = {} as Record<ConfigName, Row>;
  const answerDecisions: AnswerDecision[] = [];
  for (const name of CONFIG_NAMES) {
    const history: ChatHistoryMessage[] = [];
    if (c.first) {
      const firstChunks = await CONFIGS[name](c.first, ANSWER_K, userId);
      history.push(
        { role: "user", content: c.first },
        {
          role: "assistant",
          content: await generateAnswer(c.first, firstChunks),
        },
      );
    }
    const context = ranked[name].slice(0, ANSWER_K);
    const t = performance.now();
    const answer = await generateAnswer(
      c.question,
      context,
      undefined,
      history,
    );
    const totalMs = Math.round(retrieveMs[name] + performance.now() - t);
    const verdict = await judgeAnswer(
      c,
      answer,
      context.map((x) => x.content),
    );
    if (verdict)
      answerDecisions.push({
        caseId: c.id,
        config: name,
        question: c.question,
        context: context.map((x) => x.content),
        answer,
        verdict,
      });
    rows[name] = {
      id: c.id,
      type: c.type,
      question: c.question,
      answer,
      retrieved: ranked[name].map((x) => ({
        id: x.id,
        source: x.metadata?.source,
        chunkIndex: x.metadata?.chunkIndex,
      })),
      retrieval: support
        ? retrievalMetrics(
            ranked[name].map((x) => x.id),
            support,
            nuggets.length,
          )
        : null,
      answerNuggetRecall:
        verdict && nuggets.length
          ? verdict.nuggets_covered.length / nuggets.length
          : null,
      verdict,
      totalMs,
    };
  }
  console.log(
    `${c.id} ${CONFIG_NAMES.map((n) => `${n}: cov@5=${rows[n].retrieval?.coverage5.toFixed(2) ?? "-"} ans=${rows[n].answerNuggetRecall?.toFixed(2) ?? "-"} faithful=${rows[n].verdict?.faithful ?? "?"}`).join(" | ")}`,
  );
  return { rows, decisions, answerDecisions };
}

const mean = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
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
const fmtRate = ({ pass, of }: { pass: number; of: number }) =>
  of ? `${((100 * pass) / of).toFixed(1)}% (${pass}/${of})` : "n/a";
const fmtMean = (x: number | null) => (x === null ? "n/a" : x.toFixed(3));

function summarize(rows: Row[]) {
  const answerable = rows.filter((r) => r.type !== "out_of_scope");
  const oos = rows.filter((r) => r.type === "out_of_scope");
  return {
    coverage_at_5: mean(answerable.map((r) => r.retrieval?.coverage5)),
    coverage_at_10: mean(answerable.map((r) => r.retrieval?.coverage10)),
    recall_at_5: mean(answerable.map((r) => r.retrieval?.recall5)),
    recall_at_10: mean(answerable.map((r) => r.retrieval?.recall10)),
    alpha_ndcg_at_10: mean(answerable.map((r) => r.retrieval?.alphaNdcg10)),
    answer_nugget_recall: mean(answerable.map((r) => r.answerNuggetRecall)),
    faithfulness: rate(
      rows.filter((r) => r.verdict && !r.verdict.refused),
      (r) => r.verdict?.faithful,
    ),
    correctness: rate(answerable, (r) => r.verdict?.correct),
    refusal_out_of_scope: rate(oos, (r) => r.verdict?.refused),
    false_refusal_answerable: rate(answerable, (r) => r.verdict?.refused),
    total_p50_ms: pct(
      rows.map((r) => r.totalMs),
      50,
    ),
    total_p95_ms: pct(
      rows.map((r) => r.totalMs),
      95,
    ),
    unjudged: rows.filter((r) => !r.verdict).length,
  };
}
type Metrics = ReturnType<typeof summarize>;

function seededRandom(seed: string) {
  let h = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sample<T>(xs: T[], n: number, rand: () => number): T[] {
  const copy = [...xs];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, n);
}

function judgeAudit(
  support: SupportDecision[],
  answers: AnswerDecision[],
): string {
  const rand = seededRandom(`${LABEL}:${AUDIT_SEED}`);
  const supported = sample(
    support.filter((d) => d.supported),
    5,
    rand,
  );
  const nearMisses = sample(
    support.filter(
      (d) => !d.supported && d.chunkId.includes(`:${SAMPLE_SOURCE}-`),
    ),
    5,
    rand,
  );
  const verdicts = [
    ...sample(
      answers.filter((d) => d.verdict.faithful),
      3,
      rand,
    ),
    ...sample(
      answers.filter((d) => !d.verdict.faithful),
      2,
      rand,
    ),
  ];
  const quote = (t: string) => t.replace(/\s+/g, " ").trim();
  let n = 0;
  const supportBlock = (d: SupportDecision) =>
    [
      `### ${++n}. Support: ${d.caseId}, judge says ${d.supported ? "SUPPORTED" : "NOT SUPPORTED"}`,
      "",
      `- Question: ${d.question}`,
      `- Nugget: ${d.nugget}`,
      `- Chunk \`${d.chunkId.split(":").pop()}\`: ${quote(d.chunk)}`,
      "- Agree? (y/n):",
      "",
    ].join("\n");
  const answerBlock = (d: AnswerDecision) =>
    [
      `### ${++n}. Answer: ${d.caseId} (${d.config}), judge says faithful=${d.verdict.faithful}, correct=${d.verdict.correct}, refused=${d.verdict.refused}`,
      "",
      `- Question: ${d.question}`,
      ...d.context.map((c, i) => `- Context [${i + 1}]: ${quote(c)}`),
      `- Answer: ${quote(d.answer)}`,
      `- Judge reason: ${d.verdict.reason}`,
      "- Agree with faithful? (y/n):",
      "- Agree with correct? (y/n):",
      "",
    ].join("\n");
  return [
    `# Judge audit: ${LABEL}`,
    "",
    `15 judge decisions from this run, sampled with seed \`${LABEL}:${AUDIT_SEED}\` so the same run gives the same sample. A plain random draw would be almost all "a Gutenberg passage does not support a RAG fact", which says nothing about agreement. So the sample is stratified: 5 chunk-nugget pairs the judge marked supported, 5 it marked not supported where the chunk is from \`${SAMPLE_SOURCE}\` (near misses), and 5 answer verdicts (3 judged faithful, 2 judged unfaithful). Fill in the y/n lines; agreement = y / 15.`,
    "",
    "## Chunk supports nugget",
    "",
    ...supported.map(supportBlock),
    ...nearMisses.map(supportBlock),
    "## Answer verdicts",
    "",
    ...verdicts.map(answerBlock),
  ].join("\n");
}

async function main() {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  const cases = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, "data", "golden-dataset", "qa-pairs.json"),
      "utf8",
    ),
  ) as Case[];
  const missing = cases.filter(
    (c) => c.type !== "out_of_scope" && !c.nuggets?.length,
  );
  if (missing.length)
    throw new Error(
      `cases without nuggets: ${missing.map((c) => c.id).join(", ")}. Run scripts/build-nuggets.ts`,
    );
  const userId = await ensureEvalUser();
  const corpusSize = await prepareCorpus(userId);
  console.log(
    `Eval "${LABEL}": ${cases.length} cases, corpus ${corpusSize} chunks, configs ${CONFIG_NAMES.join(", ")}, judge ${JUDGE_MODEL}`,
  );

  const results = await mapLimit(cases, CONCURRENCY, (c) =>
    evaluateCase(c, userId),
  );
  const rowsBy = Object.fromEntries(
    CONFIG_NAMES.map((n) => [n, results.map((r) => r.rows[n])]),
  ) as Record<ConfigName, Row[]>;
  const metricsBy = Object.fromEntries(
    CONFIG_NAMES.map((n) => [n, summarize(rowsBy[n])]),
  ) as Record<ConfigName, Metrics>;
  const decisions = results.flatMap((r) => r.decisions);
  const answerDecisions = results.flatMap((r) => r.answerDecisions);

  const line = (label: string, f: (m: Metrics) => string) =>
    `| ${label} | ${CONFIG_NAMES.map((n) => f(metricsBy[n])).join(" | ")} |`;
  const report = [
    `# Eval: ${LABEL}`,
    "",
    `Run ${new Date().toISOString()}. ${cases.length} cases on \`${SAMPLE_SOURCE}\`, ranked over the eval user's corpus of ${corpusSize} chunks (\`${SAMPLE_SOURCE}\` plus ${DISTRACTOR_FILES.length} distractor files). Each config retrieves its top ${RETRIEVE_K}; the answer uses the top ${ANSWER_K}. Relevance is judged once per question over the pooled top ${RETRIEVE_K} of all configs (${decisions.length} chunk x nugget decisions). Judge: \`${JUDGE_MODEL}\` (answer prompt ${ANSWER_PROMPT_VERSION}, support prompt ${SUPPORT_PROMPT_VERSION}). Reproduce: \`EVAL_LABEL=${LABEL} pnpm evaluate\`.`,
    "",
    `| Metric | ${CONFIG_NAMES.join(" | ")} |`,
    `|---|${CONFIG_NAMES.map(() => "---").join("|")}|`,
    line("Coverage@5 (share of nuggets supported by the top 5)", (m) =>
      fmtMean(m.coverage_at_5),
    ),
    line("Coverage@10", (m) => fmtMean(m.coverage_at_10)),
    line("Recall@5 (share of pooled relevant chunks in the top 5)", (m) =>
      fmtMean(m.recall_at_5),
    ),
    line("Recall@10", (m) => fmtMean(m.recall_at_10)),
    line(`alpha-nDCG@10 (alpha=${ALPHA})`, (m) => fmtMean(m.alpha_ndcg_at_10)),
    line("Answer nugget recall", (m) => fmtMean(m.answer_nugget_recall)),
    line("Faithfulness (non-refusals)", (m) => fmtRate(m.faithfulness)),
    line("Correctness (answerable)", (m) => fmtRate(m.correctness)),
    line("Refusal on out-of-scope", (m) => fmtRate(m.refusal_out_of_scope)),
    line("False refusal (answerable)", (m) =>
      fmtRate(m.false_refusal_answerable),
    ),
    line(
      "Retrieve + answer p50 / p95",
      (m) => `${m.total_p50_ms} ms / ${m.total_p95_ms} ms`,
    ),
    line("Unjudged cases", (m) => String(m.unjudged)),
    "",
    "## Per question",
    "",
    `| Case | ${CONFIG_NAMES.map((n) => `${n}: cov@5 / α-nDCG@10 / answer nuggets`).join(" | ")} |`,
    `|---|${CONFIG_NAMES.map(() => "---").join("|")}|`,
    ...cases.map(
      (c, i) =>
        `| ${c.id} | ${CONFIG_NAMES.map((n) => {
          const r = results[i]!.rows[n];
          return r.retrieval
            ? `${r.retrieval.coverage5.toFixed(2)} / ${r.retrieval.alphaNdcg10?.toFixed(2) ?? "-"} / ${r.answerNuggetRecall?.toFixed(2) ?? "-"}`
            : `refused=${r.verdict?.refused ?? "?"}`;
        }).join(" | ")} |`,
    ),
    "",
  ].join("\n");

  const outDir = path.join(ROOT, "docs", "evals");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${LABEL}.md`), report);
  fs.writeFileSync(path.join(outDir, "latest.md"), report);
  fs.writeFileSync(
    path.join(outDir, `${LABEL}-judge-audit.md`),
    judgeAudit(decisions, answerDecisions),
  );

  for (const name of CONFIG_NAMES) {
    const { error } = await getSupabase().from("evaluation_runs").insert({
      user_id: userId,
      pipeline_config: {
        label: LABEL,
        config: name,
        mode: "in-process",
        retrieve_k: RETRIEVE_K,
        answer_k: ANSWER_K,
        corpus_chunks: corpusSize,
        judge: JUDGE_MODEL,
        answer_prompt: ANSWER_PROMPT_VERSION,
        support_prompt: SUPPORT_PROMPT_VERSION,
        cases: cases.length,
      },
      metrics: { ...metricsBy[name], judge_calls_made: judgeCalls },
      per_question: rowsBy[name],
    });
    if (error)
      console.error(
        `Could not save evaluation_runs row (${name}):`,
        error.message,
      );
  }

  console.log(`\n${report.split("## Per question")[0]}`);
  console.log(`Report: docs/evals/${LABEL}.md (${judgeCalls} judge calls)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
