"use client";

import { useEffect, useRef } from "react";
import { KeywordGraphView } from "./keyword-graph";
import type { Citation, GraphData } from "./types";

export type PanelTab = "sources" | "graph";

const SourceCard = ({
  c,
  highlighted,
}: {
  c: Citation;
  highlighted: boolean;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlighted)
      ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [highlighted]);
  const sim = c.similarity;
  return (
    <div
      ref={ref}
      className={`rounded-lg border bg-white p-3 transition-shadow ${highlighted ? "border-[#1A1A1A] shadow-[3px_3px_0_0_#1A1A1A]" : "border-[#1A1A1A]/30"}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded border border-[#1A1A1A] bg-[#D1D1F7] px-1.5 py-px font-mono text-[10px] uppercase">
          [{c.n ?? "?"}] chunk #{c.chunkIndex ?? "?"}
          {sim !== undefined && ` · ${sim.toFixed(2)} sim`}
        </span>
        {(c.foundBy ?? []).map((by) => (
          <span
            key={by}
            className="rounded-full border border-[#1A1A1A]/30 px-1.5 py-px font-mono text-[10px]"
          >
            {by === "vector" ? "meaning" : "keyword"}
          </span>
        ))}
      </div>
      <div className="mt-2 font-mono text-[11px] opacity-60 break-all">
        {c.source}
      </div>
      {sim !== undefined && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-[#1A1A1A]/10 overflow-hidden">
          <div
            className="h-full bg-[#92B57A]"
            style={{ width: `${Math.max(4, Math.min(100, sim * 100))}%` }}
          />
        </div>
      )}
      {c.snippet ? (
        <blockquote
          className={`mt-2 rounded-md p-2.5 text-[13px] leading-relaxed italic ${highlighted ? "bg-[#D1D1F7]/50" : "bg-[#F9F8F3]"}`}
        >
          “{c.snippet.trim()}
          {c.snippet.length >= 600 ? "…" : ""}”
        </blockquote>
      ) : (
        <div className="mt-2 text-[12px] opacity-50">
          Passage text isn&apos;t stored for older messages.
        </div>
      )}
    </div>
  );
};

export function SidePanel({
  tab,
  setTab,
  citations,
  highlighted,
  graph,
  graphLoading,
  maximized,
  setMaximized,
  onClose,
}: {
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  citations: Citation[];
  highlighted: number | null;
  graph: GraphData | null;
  graphLoading: boolean;
  maximized: boolean;
  setMaximized: (m: boolean) => void;
  onClose: () => void;
}) {
  const tabClass = (t: PanelTab) =>
    `flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors ${tab === t ? "border-[#1A1A1A] bg-[#D1D1F7]" : "border-[#1A1A1A]/20 bg-white hover:border-[#1A1A1A]"}`;

  return (
    <aside
      className={`flex flex-col bg-[#F2F4EC] border-l-2 border-[#1A1A1A] ${maximized ? "fixed inset-0 z-[90] border-l-0" : "fixed inset-0 z-[60] lg:static lg:z-auto lg:w-[420px] xl:w-[480px] lg:shrink-0"}`}
    >
      <div className="flex items-center justify-between gap-2 px-4 h-14 border-b-2 border-[#1A1A1A] bg-white shrink-0">
        <div className="flex gap-2">
          <button
            type="button"
            className={tabClass("sources")}
            onClick={() => setTab("sources")}
          >
            ▤ Sources ({citations.length})
          </button>
          <button
            type="button"
            className={tabClass("graph")}
            onClick={() => setTab("graph")}
          >
            ✲ Graph
          </button>
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setMaximized(!maximized)}
            className="w-8 h-8 rounded-md border border-[#1A1A1A]/20 hover:border-[#1A1A1A] text-sm"
            title={maximized ? "Restore" : "Maximize"}
          >
            {maximized ? "⤡" : "⤢"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-md border border-[#1A1A1A]/20 hover:border-[#1A1A1A] text-lg leading-none"
            title="Close"
          >
            ×
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {tab === "sources" ? (
          citations.length === 0 ? (
            <div className="text-sm opacity-60">
              No sources for this answer. Ask a question about your documents,
              then click a citation like{" "}
              <span className="font-mono rounded border px-1">[1]</span> to
              inspect the passage it came from.
            </div>
          ) : (
            <div className="space-y-3">
              {citations.map((c) => (
                <SourceCard
                  key={c.id}
                  c={c}
                  highlighted={highlighted === c.n}
                />
              ))}
            </div>
          )
        ) : graphLoading ? (
          <div className="text-sm opacity-60 animate-pulse">
            Counting terms and co-occurrences…
          </div>
        ) : graph ? (
          <div className="flex flex-col h-full min-h-[420px]">
            <div className="mb-3">
              <div className="font-semibold text-[15px] break-all">
                Keyword graph · {graph.source}
              </div>
              <div className="mt-1 rounded-md border border-[#B4442C]/40 bg-[#B4442C]/5 px-2.5 py-1.5 text-[12px] leading-snug">
                Not semantic, no AI/LLM. Nodes are the most frequent
                non-stopword terms; a link means two terms appear in the same
                chunk (thicker = more chunks).
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <KeywordGraphView graph={graph} />
            </div>
          </div>
        ) : (
          <div className="text-sm opacity-60">
            Open <span className="font-semibold">Documents</span> in the sidebar
            and click <span className="font-semibold">Build keyword graph</span>{" "}
            on a file.
          </div>
        )}
      </div>

      <div className="flex items-center justify-between px-4 h-10 border-t border-[#1A1A1A]/20 font-mono text-[10px] uppercase tracking-wider opacity-60 shrink-0">
        <span>{tab === "sources" ? "hybrid · rrf k=60" : "co-occurrence"}</span>
        <span>private to your account</span>
      </div>
    </aside>
  );
}
