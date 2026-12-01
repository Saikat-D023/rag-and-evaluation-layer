import * as dotenv from "dotenv";
import * as path from "path";

for (const f of ["apps/web/.env.local", ".env.local", ".env"])
  dotenv.config({ path: path.join(__dirname, "..", f), quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey)
  throw new Error(
    "Need NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY",
  );

const headers = {
  apikey: anonKey,
  Authorization: `Bearer ${anonKey}`,
  "Content-Type": "application/json",
};
const TABLES = [
  "profiles",
  "documents",
  "chat_sessions",
  "chat_messages",
  "evaluation_runs",
  "query_logs",
];
const randomVector = () =>
  `[${Array.from({ length: 1536 }, () => Math.random() - 0.5).join(",")}]`;

type Result = { surface: string; status: number; rowsExposed: number };

async function probeTable(table: string): Promise<Result> {
  const res = await fetch(`${url}/rest/v1/${table}?select=*`, {
    headers: { ...headers, Prefer: "count=exact", Range: "0-0" },
  });
  const total = Number(res.headers.get("content-range")?.split("/")[1] ?? 0);
  return {
    surface: `table ${table}`,
    status: res.status,
    rowsExposed: res.ok ? total : 0,
  };
}

async function probeRpc(
  label: string,
  fn: string,
  body: object,
): Promise<Result> {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const rows = res.ok ? ((await res.json()) as unknown[]) : [];
  return {
    surface: label,
    status: res.status,
    rowsExposed: Array.isArray(rows) ? rows.length : 0,
  };
}

async function main() {
  const results = [
    ...(await Promise.all(TABLES.map(probeTable))),
    await probeRpc("rpc match_documents (unscoped)", "match_documents", {
      query_embedding: randomVector(),
      match_threshold: -1,
      match_count: 10000,
    }),
    await probeRpc("rpc match_documents (scoped)", "match_documents", {
      query_embedding: randomVector(),
      match_threshold: -1,
      match_count: 10000,
      p_user_id: "00000000-0000-0000-0000-000000000000",
    }),
  ];

  const keyRole = anonKey!.startsWith("sb_publishable_")
    ? "anon"
    : (() => {
        try {
          return JSON.parse(
            Buffer.from(anonKey!.split(".")[1]!, "base64url").toString(),
          ).role as string;
        } catch {
          return "unknown";
        }
      })();
  console.log(
    `Public key role: ${keyRole}${keyRole === "anon" ? "" : "  <-- NOT an anon key: whoever has the browser bundle has this role"}`,
  );

  const open = results.filter((r) =>
    r.surface.startsWith("rpc")
      ? r.status >= 200 && r.status < 300
      : r.rowsExposed > 0,
  );
  if (keyRole !== "anon")
    open.push({ surface: "public key is not anon", status: 0, rowsExposed: 0 });
  console.log(
    `Probe as anonymous visitor (public anon key) against ${new URL(url!).host}, ${new Date().toISOString()}\n`,
  );
  console.log("| Surface | HTTP | Rows exposed |\n|---|---|---|");
  for (const r of results)
    console.log(`| ${r.surface} | ${r.status} | ${r.rowsExposed} |`);
  console.log(
    `\nOpen surfaces: ${open.length}/${results.length + 1} (incl. the key-role check). Rows exposed: ${results.reduce((s, r) => s + r.rowsExposed, 0)}`,
  );
  process.exit(open.length > 0 ? 1 : 0);
}

main();
