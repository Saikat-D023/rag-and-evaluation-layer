import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";
import { spawn, spawnSync } from "child_process";
import { randomUUID } from "crypto";
import { chunkText, getSupabase } from "../../packages/rag-core";

const ROOT = path.join(__dirname, "..", "..");
for (const f of ["apps/web/.env.local", ".env.local", ".env"])
  dotenv.config({ path: path.join(ROOT, f), quiet: true });

const CACHE = path.join(ROOT, ".cache", "bench");
const BOOKS_DIR = path.join(CACHE, "books");
const CHUNKS_PATH = path.join(CACHE, "chunks.jsonl");
const VECTORS_PATH = path.join(CACHE, "embeddings.f32");
const PLAN_PATH = path.join(CACHE, "tenants.json");
const CONTAINER = process.env.BENCH_CONTAINER || "ragx-bench";

const TENANTS = 100;
const LOADED_CHUNKS = 50_000;
const QUERIES_PER_TENANT = 5;
const DIM = 1536;
const MATCH_THRESHOLD = 0.15;
const MATCH_COUNT = 3;
const TIMED_REPEATS = 3;
const BOOK_IDS = [
  2701, 1342, 84, 11, 1661, 98, 74, 345, 174, 2600, 1400, 76, 5200, 64317, 768,
  1260, 158, 25344, 2554, 1184, 135, 28054, 36, 35, 43, 120, 219, 1232, 3207,
  996, 1497, 6130, 1727, 205, 2591, 160, 113, 514, 55, 1998, 4363, 829, 161,
  105, 141,
];

type Tenant = {
  userId: string;
  size: number;
  rows: number[];
  queries: number[];
};

function sql(script: string): string {
  const r = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      CONTAINER,
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-qAt",
    ],
    {
      input: script,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    },
  );
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout;
}

async function prepare() {
  fs.mkdirSync(BOOKS_DIR, { recursive: true });
  const needed = LOADED_CHUNKS + TENANTS * QUERIES_PER_TENANT;
  const chunks: string[] = [];
  for (const id of BOOK_IDS) {
    if (chunks.length >= needed) break;
    const file = path.join(BOOKS_DIR, `${id}.txt`);
    if (!fs.existsSync(file)) {
      const dir = `https://aleph.pglaf.org/${String(id).slice(0, -1).split("").join("/")}/${id}`;
      let text: string | null = null;
      for (const name of [`${id}-0.txt`, `${id}.txt`, `${id}-8.txt`]) {
        const res = await fetch(`${dir}/${name}`);
        if (res.ok) {
          text = Buffer.from(await res.arrayBuffer()).toString(
            name.endsWith("-8.txt") ? "latin1" : "utf8",
          );
          break;
        }
      }
      if (!text) {
        console.warn(`skip book ${id}: not found on mirror`);
        continue;
      }
      fs.writeFileSync(file, text);
      await new Promise((r) => setTimeout(r, 1000));
    }
    const raw = fs.readFileSync(file, "utf8");
    const start = raw.search(
      /\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i,
    );
    const end = raw.search(/\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG/i);
    const body = raw
      .slice(
        start >= 0 ? raw.indexOf("\n", start) + 1 : 0,
        end >= 0 ? end : undefined,
      )
      .replace(/\s+/g, " ");
    chunks.push(...chunkText(body, 500).filter((c) => c.trim().length > 100));
    console.log(`book ${id}: ${chunks.length} chunks so far`);
  }
  if (chunks.length < needed)
    throw new Error(`only ${chunks.length} chunks, need ${needed}`);
  chunks.length = needed;
  fs.writeFileSync(
    CHUNKS_PATH,
    chunks.map((c) => JSON.stringify(c)).join("\n"),
  );

  const done = fs.existsSync(VECTORS_PATH)
    ? Math.floor(fs.statSync(VECTORS_PATH).size / (DIM * 4 * 1000)) * 1000
    : 0;
  if (done > 0) {
    fs.truncateSync(VECTORS_PATH, done * DIM * 4);
    console.log(`resuming embeddings at ${done}`);
  }
  const out = fs.openSync(VECTORS_PATH, done > 0 ? "a" : "w");
  for (let i = done; i < chunks.length; i += 1000) {
    const batch = chunks.slice(i, i + 1000);
    let res: Response;
    for (;;) {
      res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model: "text-embedding-3-small", input: batch }),
      });
      if (res.status !== 429) break;
      console.log("rate limited, waiting 20s");
      await new Promise((r) => setTimeout(r, 20000));
    }
    if (!res.ok)
      throw new Error(`embeddings failed: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as {
      data: { embedding: number[]; index: number }[];
      usage: { total_tokens: number };
    };
    for (const d of body.data.sort((a, b) => a.index - b.index))
      fs.writeSync(out, Buffer.from(new Float32Array(d.embedding).buffer));
    console.log(
      `embedded ${i + batch.length}/${chunks.length} (${body.usage.total_tokens} tokens this batch)`,
    );
  }
  fs.closeSync(out);
  makePlan();
}

function makePlan() {
  const weights = Array.from({ length: TENANTS }, (_, r) => 1 / (r + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const sizes = weights.map((w) =>
    Math.max(50, Math.floor((w / total) * LOADED_CHUNKS)),
  );
  sizes[0]! += LOADED_CHUNKS - sizes.reduce((a, b) => a + b, 0);
  let cursor = 0;
  const tenants: Tenant[] = sizes.map((size) => {
    const span = size + QUERIES_PER_TENANT;
    const queries = Array.from(
      { length: QUERIES_PER_TENANT },
      (_, j) => cursor + Math.floor(((j + 0.5) * span) / QUERIES_PER_TENANT),
    );
    const rows = Array.from({ length: span }, (_, k) => cursor + k).filter(
      (i) => !queries.includes(i),
    );
    cursor += span;
    return { userId: randomUUID(), size, rows, queries };
  });
  fs.writeFileSync(PLAN_PATH, JSON.stringify(tenants));
  console.log(
    `planned ${tenants.length} tenants (largest ${sizes[0]}, smallest ${sizes[TENANTS - 1]}), queries held out from each tenant's own text`,
  );
}

function vectorLiteral(buf: Buffer, i: number): string {
  const v = new Float32Array(buf.buffer, buf.byteOffset + i * DIM * 4, DIM);
  return `[${Array.from(v, (x) => Number(x.toPrecision(7))).join(",")}]`;
}

async function load() {
  const chunks = fs
    .readFileSync(CHUNKS_PATH, "utf8")
    .split("\n")
    .map((l) => JSON.parse(l) as string);
  const vectors = fs.readFileSync(VECTORS_PATH);
  const tenants = JSON.parse(fs.readFileSync(PLAN_PATH, "utf8")) as Tenant[];

  sql(`TRUNCATE public.documents, public.chat_messages, public.chat_sessions, public.query_logs, public.evaluation_runs, public.profiles;
DELETE FROM auth.users;
ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
${tenants.map((t, i) => `INSERT INTO auth.users (id, email) VALUES ('${t.userId}', 'bench${i}@example.com'); INSERT INTO public.profiles (id, full_name) VALUES ('${t.userId}', 'bench ${i}');`).join("\n")}
ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created;
DROP INDEX IF EXISTS "embeddingIndex";`);

  const copy = spawn(
    "docker",
    [
      "exec",
      "-i",
      CONTAINER,
      "psql",
      "-U",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-q",
      "-c",
      "COPY public.documents (id, user_id, content, metadata, embedding) FROM STDIN WITH (FORMAT csv)",
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const csv = (s: string) => `"${s.replace(/"/g, '""')}"`;
  for (const [ti, t] of tenants.entries()) {
    for (const [k, i] of t.rows.entries()) {
      const line =
        [
          csv(`bench${ti}-book.txt-${k}`),
          t.userId,
          csv(chunks[i]!),
          csv(JSON.stringify({ source: `bench${ti}-book.txt`, chunkIndex: k })),
          csv(vectorLiteral(vectors, i)),
        ].join(",") + "\n";
      if (!copy.stdin.write(line))
        await new Promise((r) => copy.stdin.once("drain", r));
    }
  }
  copy.stdin.end();
  const code: number = await new Promise((r) => copy.on("close", r));
  if (code !== 0) throw new Error(`COPY exited ${code}`);
  console.log("loaded rows, building HNSW index...");
  const t0 = Date.now();
  sql(
    `SET maintenance_work_mem = '1GB'; SET max_parallel_maintenance_workers = 0; CREATE INDEX "embeddingIndex" ON public.documents USING hnsw (embedding vector_cosine_ops); ANALYZE;`,
  );
  console.log(`index built in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(
    sql(
      `SELECT count(*) || ' rows, ' || pg_size_pretty(pg_total_relation_size('public.documents')) FROM public.documents;`,
    ).trim(),
  );
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[
    Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))
  ]!;
};
const execTime = (explainJson: string) =>
  (JSON.parse(explainJson) as { "Execution Time": number }[])[0]![
    "Execution Time"
  ];

function run(label: string) {
  const vectors = fs.readFileSync(VECTORS_PATH);
  const tenants = JSON.parse(fs.readFileSync(PLAN_PATH, "utf8")) as Tenant[];
  const bucketOf = (i: number) =>
    i < 10 ? "large" : i < 50 ? "medium" : "small";
  const sample = tenants
    .map((t, i) => ({ t, i }))
    .filter(({ i }) => i < 5 || (i >= 45 && i < 50) || i >= 90);

  type QueryResult = {
    bucket: string;
    size: number;
    ms: number[];
    approx: string[];
    exact: string[];
  };
  const results: QueryResult[] = [];
  for (const { t, i } of sample) {
    for (const q of t.queries) {
      const vec = vectorLiteral(vectors, q);
      const call = `SELECT id FROM public.match_documents('${vec}'::vector, ${MATCH_THRESHOLD}, ${MATCH_COUNT}, '${t.userId}')`;
      const exactSql = `SELECT id FROM public.documents WHERE user_id = '${t.userId}' AND 1 - (embedding <=> '${vec}'::vector) > ${MATCH_THRESHOLD} ORDER BY embedding <=> '${vec}'::vector LIMIT ${MATCH_COUNT}`;
      const out = sql(`${call};
\\echo ---
${Array.from({ length: TIMED_REPEATS }, () => `EXPLAIN (ANALYZE, FORMAT JSON) ${call};`).join("\n")}
\\echo ---
BEGIN; SET LOCAL enable_indexscan = off; SET LOCAL enable_bitmapscan = off; ${exactSql}; COMMIT;`);
      const [approx, timings, exact] = out.split("---\n");
      results.push({
        bucket: bucketOf(i),
        size: t.size,
        approx: approx!.trim().split("\n").filter(Boolean),
        ms: timings!
          .trim()
          .split(/\n(?=\[)/)
          .map(execTime),
        exact: exact!
          .trim()
          .split("\n")
          .filter(
            (l) => l && l !== "BEGIN" && l !== "COMMIT" && !l.startsWith("SET"),
          ),
      });
    }
  }

  const small = tenants[TENANTS - 1]!;
  const large = tenants[0]!;
  const timeQuery = (q: string, n = 10) => {
    const out = sql(
      Array.from(
        { length: n },
        () => `EXPLAIN (ANALYZE, FORMAT JSON) ${q};`,
      ).join("\n"),
    );
    return pct(
      out
        .trim()
        .split(/\n(?=\[)/)
        .map(execTime),
      50,
    );
  };
  const docsQuery = (u: string) =>
    `SELECT metadata->>'source', count(*) FROM public.documents WHERE user_id = '${u}' GROUP BY 1`;
  const storageQuery = (u: string) =>
    `SELECT count(*) FROM public.documents WHERE user_id = '${u}'`;
  const deleteTimes = Array.from({ length: 3 }, () =>
    execTime(
      sql(
        `BEGIN; EXPLAIN (ANALYZE, FORMAT JSON) DELETE FROM public.profiles WHERE id = '${small.userId}'; ROLLBACK;`,
      ).trim(),
    ),
  );

  const byBucket = (b: string) => results.filter((r) => r.bucket === b);
  const recall = (rs: QueryResult[]) => {
    const exp = rs.reduce((s, r) => s + r.exact.length, 0);
    const got = rs.reduce(
      (s, r) => s + r.exact.filter((id) => r.approx.includes(id)).length,
      0,
    );
    return exp ? got / exp : 1;
  };
  const full = (rs: QueryResult[]) =>
    rs.filter((r) => r.approx.length >= Math.min(MATCH_COUNT, r.exact.length))
      .length / rs.length;
  const lat = (rs: QueryResult[]) => rs.flatMap((r) => r.ms);
  const f = (x: number) => x.toFixed(1);

  const lines = [
    `# DB benchmark: ${label}`,
    "",
    `Local Postgres 17.6 + pgvector 0.8.0 (\`${CONTAINER}\`), ${LOADED_CHUNKS.toLocaleString()} real \`text-embedding-3-small\` chunks from Project Gutenberg books across ${TENANTS} Workspaces (Zipf sizes: largest ${large.size}, smallest ${small.size}). Queries are held-out chunks from each Workspace's own text, run through \`match_documents(threshold ${MATCH_THRESHOLD}, k ${MATCH_COUNT})\`. Server-side execution time from \`EXPLAIN ANALYZE\`, ${TIMED_REPEATS} timed runs per query. Recall is against an exact (no-index) search with the same filter. Run: ${new Date().toISOString()}.`,
    "",
    "| Workspace size | Queries | Search p50 | Search p95 | Recall@3 vs exact | Queries with all results |",
    "|---|---|---|---|---|---|",
    ...["large", "medium", "small"].map((b) => {
      const rs = byBucket(b);
      return `| ${b} (${Math.min(...rs.map((r) => r.size))}-${Math.max(...rs.map((r) => r.size))} chunks) | ${rs.length} | ${f(pct(lat(rs), 50))} ms | ${f(pct(lat(rs), 95))} ms | ${(100 * recall(rs)).toFixed(1)}% | ${(100 * full(rs)).toFixed(1)}% |`;
    }),
    `| **all** | ${results.length} | ${f(pct(lat(results), 50))} ms | ${f(pct(lat(results), 95))} ms | ${(100 * recall(results)).toFixed(1)}% | ${(100 * full(results)).toFixed(1)}% |`,
    "",
    "| Query | Small Workspace | Large Workspace |",
    "|---|---|---|",
    `| Document list (\`/api/documents\`), p50 | ${f(timeQuery(docsQuery(small.userId)))} ms | ${f(timeQuery(docsQuery(large.userId)))} ms |`,
    `| Storage count (\`/api/storage\`), p50 | ${f(timeQuery(storageQuery(small.userId)))} ms | ${f(timeQuery(storageQuery(large.userId)))} ms |`,
    `| Delete Workspace (cascade from \`profiles\`), p50 | ${f(pct(deleteTimes, 50))} ms | n/a |`,
    "",
  ];
  const report = lines.join("\n");
  const outDir = path.join(ROOT, "docs", "benchmarks");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `db-${label}.md`), report);
  console.log(report);
}

const [cmd, label] = process.argv.slice(2);
const main = async () => {
  if (cmd === "prepare") await prepare();
  else if (cmd === "plan") makePlan();
  else if (cmd === "load") await load();
  else if (cmd === "run") run(label || "run");
  else if (cmd === "live") await live(label || "live");
  else
    throw new Error("usage: db-bench.ts prepare | plan | load | run <label>");
};
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

async function live(label: string) {
  const { data: users, error } = await getSupabase().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const owner = users.users.find((u) => u.email === "eval-runner@example.com");
  if (!owner) throw new Error("eval-runner user not found: run the eval once first");
  const vectors = fs.readFileSync(VECTORS_PATH);
  const call = async (i: number) => {
    const t0 = performance.now();
    const { data, error: e } = await getSupabase().rpc("match_documents", {
      query_embedding: vectorLiteral(vectors, i),
      match_threshold: MATCH_THRESHOLD,
      match_count: MATCH_COUNT,
      p_user_id: owner.id,
    });
    if (e) throw e;
    return { ms: performance.now() - t0, rows: (data as unknown[]).length };
  };
  await call(0);
  const runs = [];
  for (let i = 1; i <= 30; i++) runs.push(await call(i));
  const ms = runs.map((r) => r.ms);
  const line = `| ${label} | ${new Date().toISOString()} | ${runs.length} | ${pct(ms, 50).toFixed(0)} ms | ${pct(ms, 95).toFixed(0)} ms |`;
  console.log(`| Label | Run at | Calls | Round trip p50 | Round trip p95 |\n|---|---|---|---|---|\n${line}`);
  const file = path.join(ROOT, "docs", "benchmarks", "db-live.md");
  if (!fs.existsSync(file)) {
    fs.writeFileSync(
      file,
      "# Live Supabase search latency\n\nRound trip from a dev machine to the production `match_documents` RPC through supabase-js (service role), owner = eval Workspace. Includes network latency, so compare runs from the same machine only.\n\n| Label | Run at | Calls | Round trip p50 | Round trip p95 |\n|---|---|---|---|---|\n",
    );
  }
  fs.appendFileSync(file, line + "\n");
}
