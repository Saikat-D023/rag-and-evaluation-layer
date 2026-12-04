"use client";

import { useMemo, useState } from "react";
import type { GraphData } from "./types";

const W = 1000;
const H = 700;

const layout = (graph: GraphData) => {
  const n = graph.nodes.length;
  const index = new Map(graph.nodes.map((node, i) => [node.id, i]));
  const pos = graph.nodes.map((_, i) => {
    const a = (2 * Math.PI * i) / Math.max(n, 1);
    const r = 200 + (i % 3) * 60;
    return { x: W / 2 + r * Math.cos(a), y: H / 2 + r * Math.sin(a) };
  });
  const edges = graph.edges
    .map((e) => [index.get(e.source), index.get(e.target), e.weight] as const)
    .filter(
      (e): e is readonly [number, number, number] =>
        e[0] !== undefined && e[1] !== undefined,
    );
  const maxW = Math.max(1, ...edges.map((e) => e[2]));
  const k = Math.sqrt((W * H) / Math.max(n, 1)) * 0.55;
  let temp = 80;
  for (let iter = 0; iter < 350; iter++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i]!.x - pos[j]!.x;
        const dy = pos[i]!.y - pos[j]!.y;
        const d = Math.max(Math.hypot(dx, dy), 0.01);
        const f = (k * k) / d;
        disp[i]!.x += (dx / d) * f;
        disp[i]!.y += (dy / d) * f;
        disp[j]!.x -= (dx / d) * f;
        disp[j]!.y -= (dy / d) * f;
      }
    for (const [a, b, w] of edges) {
      const dx = pos[a]!.x - pos[b]!.x;
      const dy = pos[a]!.y - pos[b]!.y;
      const d = Math.max(Math.hypot(dx, dy), 0.01);
      const f = ((d * d) / k) * (0.05 + (0.25 * w) / maxW);
      disp[a]!.x -= (dx / d) * f;
      disp[a]!.y -= (dy / d) * f;
      disp[b]!.x += (dx / d) * f;
      disp[b]!.y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      disp[i]!.x += (W / 2 - pos[i]!.x) * 0.05;
      disp[i]!.y += (H / 2 - pos[i]!.y) * 0.05;
      const d = Math.max(Math.hypot(disp[i]!.x, disp[i]!.y), 0.01);
      pos[i]!.x += (disp[i]!.x / d) * Math.min(d, temp);
      pos[i]!.y += (disp[i]!.y / d) * Math.min(d, temp);
    }
    temp *= 0.985;
  }
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const PAD_X = 90;
  const PAD_Y = 50;
  for (const p of pos) {
    p.x = PAD_X + ((p.x - minX) / Math.max(maxX - minX, 1)) * (W - 2 * PAD_X);
    p.y = PAD_Y + ((p.y - minY) / Math.max(maxY - minY, 1)) * (H - 2 * PAD_Y);
  }
  return { pos, edges, maxW };
};

export function KeywordGraphView({ graph }: { graph: GraphData }) {
  const { pos, edges, maxW } = useMemo(() => layout(graph), [graph]);
  const [hover, setHover] = useState<number | null>(null);
  const maxCount = Math.max(1, ...graph.nodes.map((n) => n.count));

  const neighbours = useMemo(() => {
    const map = new Map<number, Set<number>>();
    for (const [a, b] of edges) {
      if (!map.has(a)) map.set(a, new Set());
      if (!map.has(b)) map.set(b, new Set());
      map.get(a)!.add(b);
      map.get(b)!.add(a);
    }
    return map;
  }, [edges]);

  if (graph.nodes.length === 0)
    return (
      <div className="p-6 text-sm opacity-60">
        Not enough repeated terms in this document to draw a graph. A term must
        appear at least twice.
      </div>
    );

  const active = (i: number) =>
    hover === null || hover === i || neighbours.get(hover)?.has(i);
  const hovered = hover !== null ? graph.nodes[hover] : null;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="text-[12px] px-1 pb-2 min-h-[2.5rem] opacity-80">
        {hovered ? (
          <>
            <span className="font-semibold">{hovered.id}</span> appears{" "}
            {hovered.count}× in {hovered.chunks} of {graph.chunkCount} chunks ·
            linked to{" "}
            {[...(neighbours.get(hover!) ?? [])]
              .map((i) => graph.nodes[i]!.id)
              .slice(0, 8)
              .join(", ") || "nothing"}
          </>
        ) : (
          <>
            {graph.nodes.length} terms · {edges.length} links ·{" "}
            {graph.chunkCount} chunks. Hover a term to see its neighbours.
          </>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full flex-1 min-h-0 rounded-lg border border-[#1A1A1A]/15 bg-white"
        onMouseLeave={() => setHover(null)}
      >
        {edges.map(([a, b, w]) => {
          const on = hover === null || hover === a || hover === b;
          return (
            <line
              key={`${a}-${b}`}
              x1={pos[a]!.x}
              y1={pos[a]!.y}
              x2={pos[b]!.x}
              y2={pos[b]!.y}
              stroke={on && hover !== null ? "#92B57A" : "#1A1A1A"}
              strokeOpacity={on ? 0.15 + (0.55 * w) / maxW : 0.04}
              strokeWidth={1 + (4 * w) / maxW}
            />
          );
        })}
        {graph.nodes.map((node, i) => {
          const r = 6 + 16 * Math.sqrt(node.count / maxCount);
          const on = active(i);
          return (
            <g
              key={node.id}
              onMouseEnter={() => setHover(i)}
              className="cursor-pointer"
              opacity={on ? 1 : 0.2}
            >
              <circle
                cx={pos[i]!.x}
                cy={pos[i]!.y}
                r={r}
                fill={hover === i ? "#92B57A" : "#D1D1F7"}
                stroke="#1A1A1A"
                strokeWidth={1.5}
              />
              <text
                x={pos[i]!.x + r + 4}
                y={pos[i]!.y + 4}
                fontSize={13 + 5 * (node.count / maxCount)}
                fontWeight={hover === i ? 700 : 500}
                fill="#1A1A1A"
                style={{ paintOrder: "stroke" }}
                stroke="#FFFFFF"
                strokeWidth={4}
              >
                {node.id}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
