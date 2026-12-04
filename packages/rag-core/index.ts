import { ProjectStatus, Chunk } from "@repo/shared-types";
import { OpenAI } from "openai";

// 1. Import the shared client
import { getSupabase } from "./supabase";
import { SAMPLE_DOCUMENT } from "./sample-document";
import { keywordGraph, type KeywordGraph } from "./keyword-graph";

export { keywordGraph, type KeywordGraph };

// 2. Re-export everything from supabase so it's accessible externally
export * from "./supabase";

// The OpenAI client will be instantiated locally per function using the provided apiKey
// fallback to env is handled locally if needed.

export function getRAGStatus(): ProjectStatus {
  return {
    message: "RAG core is initialized and communicating!",
    isReady: true,
  };
}

export const CHUNK_MAX_CHARS = 800;

export const chunkText = (
  text: string,
  maxChars = CHUNK_MAX_CHARS,
  overlapSentences = 1,
): string[] => {
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  const sentences: { text: string; para: number }[] = [];
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .forEach((para, p) => {
      for (const { segment } of segmenter.segment(para)) {
        let s = segment.trim();
        while (s.length > maxChars) {
          const cut = s.lastIndexOf(" ", maxChars);
          const at = cut > maxChars / 2 ? cut : maxChars;
          sentences.push({ text: s.slice(0, at).trim(), para: p });
          s = s.slice(at).trim();
        }
        if (s) sentences.push({ text: s, para: p });
      }
    });

  const render = (group: typeof sentences) =>
    group
      .map((s, i) =>
        i === 0
          ? s.text
          : (group[i - 1]!.para === s.para ? " " : "\n\n") + s.text,
      )
      .join("");

  const chunks: string[] = [];
  let current: typeof sentences = [];
  let fresh = 0;
  const flush = () => {
    if (fresh === 0) return;
    chunks.push(render(current));
    current = overlapSentences > 0 ? current.slice(-overlapSentences) : [];
    fresh = 0;
  };
  for (const s of sentences) {
    const last = current[current.length - 1];
    const paraBreak = last !== undefined && last.para !== s.para;
    const projected = render([...current, s]).length;
    if (
      fresh > 0 &&
      (projected > maxChars ||
        (paraBreak && render(current).length >= maxChars / 2))
    )
      flush();
    if (render([...current, s]).length > maxChars) current = [];
    current.push(s);
    fresh++;
  }
  flush();
  return chunks;
};

export const processTextIntoChunks = (
  text: string,
  sourceName: string,
): Chunk[] => {
  const rawStrings = chunkText(text);
  return rawStrings.map((str, i) => ({
    id: `${sourceName}-${i}`,
    text: str,
    metadata: {
      source: sourceName,
      chunkIndex: i,
    },
  }));
};

export const ownedChunkId = (chunkId: string, userId?: string) =>
  userId ? `${userId}:${chunkId}` : chunkId;

export const insertChunks = async (chunks: Chunk[], userId?: string) => {
  console.log(`Upserting ${chunks.length} chunks to Supabase...`);
  const { data, error } = await getSupabase()
    .from("documents")
    .upsert(
      chunks.map((c) => ({
        id: ownedChunkId(c.id, userId),
        user_id: userId,
        content: c.text,
        metadata: c.metadata,
      })),
    );
  if (error) throw error;
  return data;
};

export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIMENSIONS = 1536;
const EMBEDDING_BATCH = 64;
export const MATCH_THRESHOLD = 0.15;

export const embedTexts = async (
  texts: string[],
  onBatch?: (done: number, total: number) => void,
): Promise<number[][]> => {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBEDDING_BATCH) {
    const batch = texts.slice(i, i + EMBEDDING_BATCH);
    const response = await client.embeddings.create({
      model: EMBEDDING_MODEL,
      input: batch,
    });
    const vectors = [...response.data]
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
    if (vectors.length !== batch.length)
      throw new Error(
        `embeddings: expected ${batch.length} vectors, got ${vectors.length}`,
      );
    out.push(...vectors);
    onBatch?.(out.length, texts.length);
  }
  return out;
};

export const generateEmbeddings = async (query: string) =>
  (await embedTexts([query]))[0];

export type IngestProgress = {
  stage: "embedding" | "saving";
  done: number;
  total: number;
};

export const syncChunksWithEmbeddings = async (
  chunks: Chunk[],
  userId?: string,
  onProgress?: (event: IngestProgress) => void,
) => {
  console.log(`Generating embeddings for ${chunks.length} chunks...`);
  const embeddings = await embedTexts(
    chunks.map((c) => c.text),
    (done, total) => onProgress?.({ stage: "embedding", done, total }),
  );
  onProgress?.({ stage: "saving", done: 0, total: chunks.length });
  const enrichedChunks = chunks.map((chunk, i) => ({
    id: ownedChunkId(chunk.id, userId),
    user_id: userId,
    content: chunk.text,
    metadata: chunk.metadata,
    embedding: embeddings[i],
  }));
  const { error } = await getSupabase()
    .from("documents")
    .upsert(enrichedChunks, { onConflict: "id" });
  if (error) throw error;
};

export const retrieveRelevantChunks = async (
  query: string,
  limit = 3,
  userId?: string,
  sources?: string[],
) => {
  const queryEmbedding = await generateEmbeddings(query);
  const { data, error } = sources?.length
    ? await getSupabase().rpc("match_documents_scoped", {
        query_embedding: queryEmbedding,
        match_count: limit,
        p_user_id: userId,
        p_sources: sources,
      })
    : await getSupabase().rpc("match_documents", {
        query_embedding: queryEmbedding,
        match_threshold: MATCH_THRESHOLD,
        match_count: limit,
        p_user_id: userId,
      });
  if (error) throw error;
  return data;
};

export type ChatHistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

export const generateAnswer = async (
  query: string,
  chunks: { content: string }[],
  apiKey?: string,
  history: ChatHistoryMessage[] = [],
) => {
  if (chunks.length === 0) {
    return "I'm sorry, I couldn't find any relevant information in the database.";
  }
  const contextText = chunks.map((c) => c.content).join("\n\n");
  const openai = new OpenAI({ apiKey: apiKey || process.env.OPENAI_API_KEY });
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0,
    messages: [
      {
        role: "system",
        content: `You are a helpful assistant. Use the provided context to answer the user's question.
                Context:\n${contextText}`,
      },
      ...history,
      { role: "user", content: query },
    ],
  });
  return response.choices[0]?.message?.content ?? "";
};

export type RetrievedChunk = {
  id: string;
  content: string;
  metadata?: { source?: string; chunkIndex?: number };
};

export const retrieveKeyword = async (
  query: string,
  limit = 3,
  userId?: string,
  sources?: string[],
): Promise<RetrievedChunk[]> => {
  const { data, error } = sources?.length
    ? await getSupabase().rpc("match_documents_fts_scoped", {
        query_text: query,
        match_count: limit,
        p_user_id: userId ?? null,
        p_sources: sources,
      })
    : await getSupabase().rpc("match_documents_fts", {
        query_text: query,
        match_count: limit,
        p_user_id: userId ?? null,
      });
  if (error) throw error;
  return data ?? [];
};

export type HybridChunk = RetrievedChunk & {
  rrfScore: number;
  similarity?: number;
  foundBy: ("keyword" | "vector")[];
};

const RRF_K = 60;
const RRF_CANDIDATES = 20;

export const retrieveHybrid = async (
  query: string,
  limit = 3,
  userId?: string,
  {
    onStep,
    sources,
  }: { onStep?: (step: RetrievalStep) => void; sources?: string[] } = {},
): Promise<HybridChunk[]> => {
  const depth = Math.max(limit, RRF_CANDIDATES);
  const timed = async (
    stage: "keyword" | "vector",
    run: () => Promise<RetrievedChunk[]>,
  ) => {
    onStep?.({ stage, status: "active" });
    const started = Date.now();
    let result: RetrievedChunk[];
    try {
      result = await run();
    } catch (error) {
      onStep?.({ stage, status: "error", ms: Date.now() - started });
      throw error;
    }
    onStep?.({
      stage,
      status: "done",
      count: result.length,
      ms: Date.now() - started,
    });
    return result;
  };
  const [vector, keyword] = await Promise.all([
    timed(
      "vector",
      async () =>
        ((await retrieveRelevantChunks(query, depth, userId, sources)) ??
          []) as (RetrievedChunk & { similarity?: number })[],
    ),
    timed("keyword", () => retrieveKeyword(query, depth, userId, sources)),
  ]);
  const started = Date.now();
  const fused = new Map<string, HybridChunk>();
  for (const [by, list] of [
    ["vector", vector],
    ["keyword", keyword],
  ] as const) {
    list.forEach((chunk, rank) => {
      const entry: HybridChunk = fused.get(chunk.id) ?? {
        id: chunk.id,
        content: chunk.content,
        metadata: chunk.metadata,
        rrfScore: 0,
        foundBy: [],
      };
      entry.rrfScore += 1 / (RRF_K + rank + 1);
      entry.foundBy.push(by);
      if ("similarity" in chunk && typeof chunk.similarity === "number")
        entry.similarity = chunk.similarity;
      fused.set(chunk.id, entry);
    });
  }
  const top = [...fused.values()]
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, limit);
  onStep?.({
    stage: "fusion",
    status: "done",
    count: top.length,
    candidates: fused.size,
    ms: Date.now() - started,
  });
  return top;
};

export type RetrievalStep = {
  stage: "keyword" | "vector" | "fusion";
  status: "active" | "done" | "error";
  count?: number;
  candidates?: number;
  ms?: number;
};

export const buildKeywordGraph = async (
  userId: string,
  source: string,
): Promise<KeywordGraph | null> => {
  const { data, error } = await getSupabase()
    .from("documents")
    .select("content")
    .eq("user_id", userId)
    .eq("metadata->>source", source);
  if (error) throw error;
  if (!data || data.length === 0) return null;
  return keywordGraph(data.map((r) => r.content as string));
};

export const SAMPLE_DOCUMENT_SOURCE = SAMPLE_DOCUMENT.source;

export const seedSampleDocument = async (userId: string) => {
  const rows = SAMPLE_DOCUMENT.chunks.map((chunk, chunkIndex) => ({
    id: ownedChunkId(`${SAMPLE_DOCUMENT.source}-${chunkIndex}`, userId),
    user_id: userId,
    content: chunk.text,
    metadata: { source: SAMPLE_DOCUMENT.source, chunkIndex },
    embedding: chunk.embedding,
  }));
  const { error } = await getSupabase()
    .from("documents")
    .upsert(rows, { onConflict: "id" });
  if (error) throw error;
  return rows.length;
};

export const reembedAllDocuments = async (
  onProgress?: (done: number) => void,
) => {
  const PAGE = 200;
  let done = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await getSupabase()
      .from("documents")
      .select("id, content")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    const embeddings = await embedTexts(data.map((r) => r.content as string));
    for (let i = 0; i < data.length; i++) {
      const { error: updateError } = await getSupabase()
        .from("documents")
        .update({ embedding: embeddings[i] })
        .eq("id", data[i]!.id);
      if (updateError) throw updateError;
    }
    done += data.length;
    onProgress?.(done);
    if (data.length < PAGE) break;
  }
  return done;
};
