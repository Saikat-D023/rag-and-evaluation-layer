import Image from "next/image";
import Link from "next/link";

export const metadata = { title: "Architecture · Ragatouille" };

export default function DocsPage() {
  return (
    <main className="min-h-screen bg-[#F9F8F3] text-[#1A1A1A]">
      <div className="max-w-5xl mx-auto px-6 py-12 space-y-8">
        <Link
          href="/"
          className="font-mono text-[11px] uppercase tracking-wider opacity-60 hover:opacity-100"
        >
          ← Ragatouille
        </Link>
        <h1 className="font-display font-black text-4xl sm:text-5xl uppercase tracking-tight">
          Architecture
        </h1>

        <Image
          src="/architecture.png"
          alt="One query end to end: keyword and meaning search, RRF merge, top 3 chunks, answer, then the FreshStack-style eval"
          width={962}
          height={652}
          className="w-full h-auto rounded-xl border-2 border-[#1A1A1A] shadow-[6px_6px_0_0_#D1D1F7]"
          priority
        />

        <section className="space-y-3 text-[15px] leading-relaxed">
          <h2 className="font-semibold text-xl">1. Answering</h2>
          <p>
            Your question runs two searches over every chunk of your documents
            at once: a <b>keyword search</b> (Postgres full-text) and a{" "}
            <b>meaning search</b> (OpenAI embeddings in pgvector). Each returns
            its own ranking. <b>Reciprocal Rank Fusion</b> merges them, so a
            chunk ranked well by both wins. The top 3 chunks go to the model,
            which answers and cites them as [1], [2], [3].
          </p>
        </section>

        <section className="space-y-3 text-[15px] leading-relaxed">
          <h2 className="font-semibold text-xl">2. Eval (FreshStack-style)</h2>
          <p>
            Each test question has a reference answer split into facts. An LLM
            judge checks which retrieved chunk supports which fact, using
            exactly the chunks the model saw. That gives coverage (facts found),
            α-nDCG (penalises repeats), answer facts and faithfulness. Here only
            2 of 3 facts were in any chunk, so the verdict is{" "}
            <b>fix retrieval, not the prompt</b>.
          </p>
        </section>
      </div>
    </main>
  );
}
