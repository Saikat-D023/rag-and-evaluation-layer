import "../../packages/rag-core/supabase";
import { OpenAI } from "openai";
const client = new OpenAI({ apiKey: process.env.OPENROUTER_API_KEY, baseURL: "https://openrouter.ai/api/v1" });
(async () => { for (const model of ["nvidia/nemotron-3.5-embed-1b:free", "nvidia/nemotron-3-embed-1b:free"]) {
  try {
    const r = await client.embeddings.create({ model, input: "hello world", dimensions: 1536 });
    console.log(model, "-> dims", r.data[0]?.embedding.length, "served by", r.model);
  } catch (e: any) { console.log(model, "-> ERROR", e.status, e.message?.slice(0, 200)); }
}
console.log("key present:", !!process.env.OPENROUTER_API_KEY); })();
