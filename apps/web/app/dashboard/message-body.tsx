"use client";

import { Fragment, type ReactNode } from "react";
import type { Citation } from "./types";

const inline = (
  text: string,
  citations: Citation[],
  onCite: (n: number) => void,
  keyBase: string,
): ReactNode[] =>
  text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\](?:\s*\[\d+\])*)/g)
    .map((part, i) => {
      const key = `${keyBase}-${i}`;
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={key}>{part.slice(2, -2)}</strong>;
      if (part.startsWith("`") && part.endsWith("`"))
        return (
          <code
            key={key}
            className="font-mono text-[0.85em] bg-[#1A1A1A]/5 px-1 rounded"
          >
            {part.slice(1, -1)}
          </code>
        );
      if (/^\[\d+\]/.test(part)) {
        const nums = [...part.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
        return (
          <Fragment key={key}>
            {nums.map((n) => {
              const c = citations.find((x) => x.n === n);
              if (!c) return <Fragment key={n}>[{n}]</Fragment>;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => onCite(n)}
                  className="mx-0.5 inline-flex items-center gap-1 align-baseline rounded border border-[#1A1A1A]/40 bg-[#D1D1F7] px-1.5 py-px font-mono text-[11px] leading-tight hover:bg-[#92B57A] hover:text-white transition-colors"
                  title={`${c.source} · chunk ${c.chunkIndex ?? "?"}`}
                >
                  [{n}] {c.source.replace(/\.[a-z0-9]+$/i, "")}
                  {c.chunkIndex !== undefined && ` · #${c.chunkIndex}`}
                </button>
              );
            })}
          </Fragment>
        );
      }
      return <Fragment key={key}>{part}</Fragment>;
    });

export function MessageBody({
  content,
  citations = [],
  onCite,
}: {
  content: string;
  citations?: Citation[];
  onCite: (n: number) => void;
}) {
  const blocks = content.split(/\n{2,}/);
  return (
    <div className="space-y-3 leading-relaxed text-[15px]">
      {blocks.map((block, bi) => {
        const lines = block.split("\n");
        const isList = lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l));
        if (isList)
          return (
            <ul key={bi} className="list-disc pl-5 space-y-1">
              {lines.map((l, li) => (
                <li key={li}>
                  {inline(
                    l.replace(/^\s*([-*•]|\d+\.)\s+/, ""),
                    citations,
                    onCite,
                    `${bi}-${li}`,
                  )}
                </li>
              ))}
            </ul>
          );
        const heading = /^#{1,4}\s+/.test(block);
        return (
          <p
            key={bi}
            className={`whitespace-pre-wrap ${heading ? "font-semibold text-[16px]" : ""}`}
          >
            {inline(
              block.replace(/^#{1,4}\s+/, ""),
              citations,
              onCite,
              `${bi}`,
            )}
          </p>
        );
      })}
    </div>
  );
}
