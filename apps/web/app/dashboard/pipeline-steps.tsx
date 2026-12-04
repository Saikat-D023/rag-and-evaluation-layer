"use client";

import { useState } from "react";
import { STEP_LABELS, type PipelineStep } from "@/utils/pipeline";

const stepFraction = (s?: PipelineStep) => {
  if (!s) return 0;
  if (s.status === "done") return 1;
  if (s.status === "active" && s.total) return (s.done ?? 0) / s.total;
  return s.status === "active" ? 0.15 : 0;
};

export const pipelineProgress = (
  order: string[],
  steps: Record<string, PipelineStep>,
  weights: Record<string, number> = {},
) => {
  const total = order.reduce((a, id) => a + (weights[id] ?? 1), 0);
  const done = order.reduce(
    (a, id) => a + (weights[id] ?? 1) * stepFraction(steps[id]),
    0,
  );
  return total ? done / total : 0;
};

const Dot = ({ status }: { status: PipelineStep["status"] }) => {
  if (status === "done")
    return (
      <span className="inline-flex w-4 h-4 rounded-full bg-[#92B57A] border border-[#1A1A1A] text-white text-[9px] leading-none flex items-center justify-center">
        ✓
      </span>
    );
  if (status === "error")
    return (
      <span className="inline-flex w-4 h-4 rounded-full bg-[#B4442C] border border-[#1A1A1A] text-white text-[9px] leading-none flex items-center justify-center">
        !
      </span>
    );
  if (status === "active")
    return (
      <span className="inline-block w-4 h-4 rounded-full border-2 border-[#1A1A1A] border-t-transparent animate-spin" />
    );
  return <span className="inline-block w-4 h-4 rounded-full border border-[#1A1A1A]/30" />;
};

export function PipelineSteps({
  order,
  steps,
  weights,
  title,
  running,
}: {
  order: string[];
  steps: Record<string, PipelineStep>;
  weights?: Record<string, number>;
  title: string;
  running: boolean;
}) {
  const [open, setOpen] = useState(true);
  const progress = pipelineProgress(order, steps, weights);
  const totalMs = order.reduce((a, id) => a + (steps[id]?.ms ?? 0), 0);
  const failed = order.some((id) => steps[id]?.status === "error");
  const expanded = running || open;

  return (
    <div className="rounded-lg border border-[#1A1A1A]/15 bg-[#F9F8F3] px-3 py-2.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-3 text-left"
      >
        <span className="font-mono text-[10px] uppercase tracking-wider opacity-70">
          {title}
          {!running && !failed && totalMs > 0 && (
            <span className="opacity-60">
              {" "}
              · {order.length} steps · {(totalMs / 1000).toFixed(1)}s
            </span>
          )}
        </span>
        {!running && (
          <span className="font-mono text-[10px] opacity-50">
            {open ? "hide" : "show"}
          </span>
        )}
      </button>
      <div className="mt-2 h-1.5 w-full rounded-full bg-[#1A1A1A]/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${failed ? "bg-[#B4442C]" : "bg-[#92B57A]"} ${running ? "bg-[length:20px_20px] bg-[linear-gradient(45deg,rgba(255,255,255,.35)_25%,transparent_25%,transparent_50%,rgba(255,255,255,.35)_50%,rgba(255,255,255,.35)_75%,transparent_75%)]" : ""}`}
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
      </div>
      {expanded && (
        <ol className="mt-3 space-y-2">
          {order.map((id) => {
            const s = steps[id] ?? { id, status: "pending" as const };
            return (
              <li key={id} className="flex gap-2.5 items-start">
                <span className="mt-0.5 shrink-0">
                  <Dot status={s.status} />
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[13px] font-medium ${s.status === "pending" ? "opacity-40" : ""}`}
                  >
                    {s.label ?? STEP_LABELS[id] ?? id}
                    {s.ms !== undefined && s.status === "done" && (
                      <span className="ml-2 font-mono text-[10px] opacity-50">
                        {s.ms < 1000
                          ? `${s.ms}ms`
                          : `${(s.ms / 1000).toFixed(1)}s`}
                      </span>
                    )}
                  </div>
                  {s.detail && (
                    <div className="text-[12px] opacity-60 break-words">
                      {s.detail}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
