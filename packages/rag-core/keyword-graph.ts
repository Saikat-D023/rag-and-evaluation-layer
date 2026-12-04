export type KeywordGraph = {
  nodes: { id: string; count: number; chunks: number }[];
  edges: { source: string; target: string; weight: number }[];
  chunkCount: number;
};

const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each either else etc even ever every few for from further get gets got had has have having he her here hers herself him himself his how however i if in into is it its itself just let like made make many may me might more most much must my myself no nor not now of off often on once one only or other others our ours ourselves out over own per rather same says she should since so some such than that the their theirs them themselves then there these they this those though through thus to too toward towards under until up upon us use used uses using very via was way we well were what when where whether which while who whom whose why will with within without would yet you your yours yourself yourselves new two three first second another based within across along among around`.split(
    /\s+/,
  ),
);

const MAX_NODES = 40;
const MAX_EDGES = 90;

const terms = (text: string) =>
  (text.toLowerCase().match(/[a-z][a-z0-9-]*[a-z0-9]/g) ?? []).filter(
    (w) => w.length > 2 && !STOPWORDS.has(w),
  );

export const keywordGraph = (chunks: string[]): KeywordGraph => {
  const chunkTerms = chunks.map((c) => terms(c));
  const count = new Map<string, number>();
  const chunkFreq = new Map<string, number>();
  for (const list of chunkTerms) {
    for (const t of list) count.set(t, (count.get(t) ?? 0) + 1);
    for (const t of new Set(list))
      chunkFreq.set(t, (chunkFreq.get(t) ?? 0) + 1);
  }

  const kept = [...count.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_NODES)
    .map(([t]) => t);
  const keep = new Set(kept);

  const pairs = new Map<string, number>();
  for (const list of chunkTerms) {
    const present = [...new Set(list)].filter((t) => keep.has(t)).sort();
    for (let i = 0; i < present.length; i++)
      for (let j = i + 1; j < present.length; j++) {
        const key = `${present[i]}\u0000${present[j]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
  }

  const edges = [...pairs.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_EDGES)
    .map(([key, weight]) => {
      const [source, target] = key.split("\u0000") as [string, string];
      return { source, target, weight };
    });

  const linked = new Set(edges.flatMap((e) => [e.source, e.target]));

  return {
    nodes: kept
      .filter((id) => linked.has(id))
      .map((id) => ({
        id,
        count: count.get(id)!,
        chunks: chunkFreq.get(id)!,
      })),
    edges,
    chunkCount: chunks.length,
  };
};
