import type { PipelineStep } from "@/utils/pipeline";

export type Citation = {
  n?: number;
  id: string;
  source: string;
  chunkIndex?: number;
  snippet?: string;
  similarity?: number;
  foundBy?: ("keyword" | "vector")[];
};

export type GraphData = {
  source: string;
  nodes: { id: string; count: number; chunks: number }[];
  edges: { source: string; target: string; weight: number }[];
  chunkCount: number;
};

export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  kind?: "chat" | "upload" | "graph";
  isStreaming?: boolean;
  error?: boolean;
  limitOnChat?: boolean;
  errorTitle?: string;
  steps?: Record<string, PipelineStep>;
  stepOrder?: string[];
  citations?: Citation[];
  model?: string;
  scope?: string[];
  createdAt?: number;
  graphSource?: string;
};

export type Session = { id: string; title: string; updatedAt: string };
export type DocumentStat = { source: string; chunkCount: number };
