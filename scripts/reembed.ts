import { EMBEDDING_MODEL, reembedAllDocuments } from "../packages/rag-core";

async function main() {
  console.log(`Re-embedding every documents row with ${EMBEDDING_MODEL}...`);
  const total = await reembedAllDocuments((done) =>
    console.log(`  ${done} rows re-embedded`),
  );
  console.log(`done: ${total} rows`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
