/// <reference path="./wink-bm25-text-search.d.ts" />
import { ProjectStatus, Chunk } from "@repo/shared-types";
import { OpenAI } from "openai";
import bm25 from "wink-bm25-text-search";

// 1. Import the shared client
import { supabase } from "./supabase";
import { SAMPLE_DOCUMENT } from "./sample-document";

// 2. Re-export everything from supabase so it's accessible externally
export * from "./supabase";

// The OpenAI client will be instantiated locally per function using the provided apiKey
// fallback to env is handled locally if needed.

// --- Logic remains the same, but uses the imported 'supabase' ---

export function getRAGStatus(): ProjectStatus {
  return {
    message: "RAG core is initialized and communicating!",
    isReady: true,
  };
}

export const chunkText = (text: string, size: number = 500): string[] => {
  const chunks: string[] = [];
  let index = 0;
  while (index < text.length) {
    chunks.push(text.slice(index, index + size));
    index += size;
  }
  return chunks;
};

export const processTextIntoChunks = (
  text: string,
  sourceName: string,
): Chunk[] => {
  const rawStrings = chunkText(text, 500);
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
  const { data, error } = await supabase.from("documents").upsert(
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

export const generateEmbeddings = async (text: string, apiKey?: string) => {
  const openai = new OpenAI({ apiKey: apiKey || process.env.OPENAI_API_KEY });
  const response = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: text,
  });
  return response.data[0]?.embedding;
};

export const syncChunksWithEmbeddings = async (
  chunks: Chunk[],
  userId?: string,
  apiKey?: string,
) => {
  console.log(`Generating embeddings for ${chunks.length} chunks...`);
  const enrichedChunks = await Promise.all(
    chunks.map(async (chunk) => {
      const embedding = await generateEmbeddings(chunk.text, apiKey);
      return {
        id: ownedChunkId(chunk.id, userId),
        user_id: userId,
        content: chunk.text,
        metadata: chunk.metadata,
        embedding: embedding,
      };
    }),
  );
  const { error } = await supabase
    .from("documents")
    .upsert(enrichedChunks, { onConflict: "id" });
  if (error) throw error;
};

export const retrieveRelevantChunks = async (
  query: string,
  limit = 3,
  userId?: string,
  apiKey?: string,
) => {
  const queryEmbedding = await generateEmbeddings(query, apiKey);
  const { data, error } = await supabase.rpc("match_documents", {
    query_embedding: queryEmbedding,
    match_threshold: 0.15,
    match_count: limit,
    p_user_id: userId, // Assuming RPC is updated or handles null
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

export const retrieveHybrid = async (
  query: string,
  limit = 3,
  userId?: string,
  apiKey?: string,
) => {
  // 1. Get results from Supabase
  const vectorResults = await retrieveRelevantChunks(query, 10, userId, apiKey);

  if (vectorResults.length < 3) {
    return vectorResults.slice(0, limit);
  }

  // 2. Initialize the engine
  const engine = bm25();
  engine.defineConfig({ fldWeights: { content: 1 } });

  // 3. IMPORTANT: Define prep tasks (wink-bm25 REQUIRES this to process text)
  engine.definePrepTasks([
    (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean),
  ]);

  // 4. Add documents with an EXPLICIT unique ID as the second argument
  vectorResults.forEach((res: any, i: number) => {
    const doc = { content: res.content || "" };
    // The second argument 'i' is the key here!
    console.log(`so the res.content is ${res.content}`);
    engine.addDoc(doc, i);
  });

  try {
    engine.consolidate();
    const results = engine.search(query);

    if (results.length === 0) {
      return vectorResults.slice(0, limit);
    }

    return results
      .map((item: any) => {
        // item[0] is the 'i' we passed above
        const originalDoc = vectorResults[item[0] as number];
        return { ...originalDoc, bm25Score: item[1] };
      })
      .slice(0, limit);
  } catch (e) {
    console.error("Hybrid Search Fallback:", e);
    return vectorResults.slice(0, limit);
  }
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
  const { error } = await supabase
    .from("documents")
    .upsert(rows, { onConflict: "id" });
  if (error) throw error;
  return rows.length;
};
