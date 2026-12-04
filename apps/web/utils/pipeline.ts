import type { RetrievalStep } from "@repo/rag-core";

export type PipelineStep = {
  id: string;
  status: "pending" | "active" | "done" | "error";
  label?: string;
  detail?: string;
  ms?: number;
  done?: number;
  total?: number;
};

export const STEP_LABELS: Record<string, string> = {
  upload: "Upload file",
  read: "Extract text",
  chunk: "Split into chunks",
  embed: "Embed chunks (meaning vectors)",
  save: "Save to your index",
  keyword: "Keyword search (Postgres full-text)",
  vector: "Meaning search (embed question → vector similarity)",
  fusion: "Merge results (Reciprocal Rank Fusion)",
  generate: "Generate answer",
};

export const UPLOAD_STEPS = ["upload", "read", "chunk", "embed", "save"];
export const CHAT_STEPS = ["keyword", "vector", "fusion", "generate"];

export const FREE_LIMIT_MESSAGE = "Free limit is over";

export const friendlyError = (
  error: unknown,
  { ownKey = false }: { ownKey?: boolean } = {},
) => {
  const message = error instanceof Error ? error.message : String(error);
  const status = (error as { status?: number } | null)?.status;
  if (
    status === 429 ||
    status === 402 ||
    /^(429|402)\b|free-models-per-day|insufficient_quota|exceeded your current quota|rate limit/i.test(
      message,
    )
  )
    return FREE_LIMIT_MESSAGE;
  if (status === 401 || /^401\b/.test(message))
    return ownKey
      ? "Your OpenRouter key was rejected. Update it in Settings."
      : "The AI service rejected the server's API key.";
  return message;
};

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

export const retrievalStep = (
  s: RetrievalStep,
  scoped: boolean,
): PipelineStep => {
  if (s.status !== "done") return { id: s.stage, status: s.status, ms: s.ms };
  const n = s.count ?? 0;
  const within = scoped ? " in scoped docs" : "";
  const detail =
    s.stage === "keyword"
      ? `${plural(n, "chunk")}${within} share words with your question`
      : s.stage === "vector"
        ? scoped
          ? `${plural(n, "chunk")} in scoped docs ranked by meaning (no cutoff)`
          : `${plural(n, "chunk")} close in meaning (cosine ≥ 0.15)`
        : `${plural(s.candidates ?? 0, "unique candidate")} → top ${n} kept (k=60)`;
  return { id: s.stage, status: "done", detail, ms: s.ms };
};
