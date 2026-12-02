import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

const ROOT = path.join(__dirname, "..");
for (const f of ["apps/web/.env.local", ".env.local", ".env"])
  dotenv.config({ path: path.join(ROOT, f), quiet: true });

const DATASET = path.join(ROOT, "data", "golden-dataset", "qa-pairs.json");
const MODEL = "gpt-4o";

const SYSTEM = `You split a reference answer into atomic nuggets for retrieval evaluation.
A nugget is one self-contained fact from the reference that a passage could support or not support on its own.
Rules:
- Use only facts stated in the reference. Never add facts, examples or background.
- Aim for 3-4 nuggets. If the reference holds fewer distinct facts, return fewer; never split one fact into paraphrases to reach a count.
- Each nugget is a short declarative sentence that makes sense without the question.
Return only JSON: {"nuggets": string[]}`;

type Case = {
  id: string;
  question: string;
  first?: string;
  ground_truth: string;
  nuggets?: string[];
  [k: string]: unknown;
};

async function main() {
  const cases = JSON.parse(fs.readFileSync(DATASET, "utf8")) as Case[];
  for (const c of cases) {
    if (c.nuggets || c.ground_truth.startsWith("REFUSE")) continue;
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `${c.first ? `EARLIER TURN: ${c.first}\n` : ""}QUESTION: ${c.question}\nREFERENCE: ${c.ground_truth}`,
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`${c.id}: ${res.status} ${await res.text()}`);
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const { nuggets } = JSON.parse(
      body.choices?.[0]?.message?.content ?? "{}",
    ) as {
      nuggets?: unknown;
    };
    if (
      !Array.isArray(nuggets) ||
      nuggets.length === 0 ||
      !nuggets.every((n) => typeof n === "string")
    )
      throw new Error(`${c.id}: bad nuggets ${JSON.stringify(nuggets)}`);
    c.nuggets = nuggets;
    console.log(`${c.id}: ${nuggets.length} nuggets`);
  }
  fs.writeFileSync(
    DATASET,
    `[\n${cases.map((c) => `  ${JSON.stringify(c)}`).join(",\n")}\n]\n`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
