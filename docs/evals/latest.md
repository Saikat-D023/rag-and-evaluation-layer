# Eval: step3-hybrid-rrf

Run 2026-12-02T12:06:15.442Z, in-process: `retrieveHybrid` (k=3) then `generateAnswer` on the same chunks, which the judge also grades against. 33 cases on `sample1.txt` (20 single-chunk, 5 multi-chunk, 5 out-of-scope, 3 follow-ups). Judge: `gpt-4o` (prompt v1). Reproduce: `pnpm exec tsx scripts/run-eval.ts step3-hybrid-rrf`.

| Metric | Result |
|---|---|
| Retrieval hit (an expected chunk retrieved, answerable cases) | 100.0% (28/28) |
| Retrieval complete (all expected chunks, multi-chunk cases) | 80.0% (4/5) |
| Correctness (answerable cases) | 82.1% (23/28) |
| Faithfulness (every claim supported by retrieved chunks, non-refusals) | 71.9% (23/32) |
| Refusal on out-of-scope questions | 20.0% (1/5) |
| False refusal on answerable questions | 0.0% (0/28) |
| Retrieve + answer p50 / p95 | 2606 ms / 6685 ms |
| Unjudged cases | 0 |

## Failures

- **s14** (single) What kinds of internal AI assistants can companies build with RAG?
  - retrieved chunks: [4, 0, 1]
  - answer: Companies can build various types of internal AI assistants using Retrieval-Augmented Generation (RAG) systems, including: 1. **Customer Support Assistants**: These AI assistants can answer frequently asked questions, provide troubleshooting guidance, and assist customers by retrieving relevant info
  - judge: refused=false faithful=false correct=false: The answer includes types of assistants not mentioned in the context, such as training, project management, sales, and compliance assistants.
- **s15** (single) Why does updating the knowledge base not require retraining the language model?
  - retrieved chunks: [5, 4, 2]
  - answer: Updating the knowledge base does not require retraining the language model because the model operates using a retrieval-augmented generation (RAG) approach. In this system, the language model retrieves relevant information from a dynamic database or knowledge base at inference time, rather than rely
  - judge: refused=false faithful=false correct=false: The answer includes unsupported claims about the retrieval-augmented generation (RAG) approach and the retrieval mechanism, which are not mentioned in the context.
- **s16** (single) Which factors influence retrieval performance?
  - retrieved chunks: [5, 6, 0]
  - answer: Retrieval performance in Retrieval-Augmented Generation (RAG) systems is influenced by several factors, including: 1. **Chunking Strategy**: How the documents are divided into smaller segments or chunks can affect the relevance of the retrieved information. 2. **Embedding Model Selection**: The choi
  - judge: refused=false faithful=false correct=false: The answer includes factors not mentioned in the context, such as reranking models and hybrid search techniques, making it unfaithful and incorrect.
- **m01** (multi) Describe every step the ingestion pipeline performs.
  - retrieved chunks: [3, 1, 5]
  - answer: The ingestion pipeline in a typical Retrieval-Augmented Generation (RAG) system performs several key steps to process raw documents and prepare them for retrieval and generation. Here are the steps involved: 1. **Document Ingestion**: Raw documents are collected from various sources, which could inc
  - judge: refused=false faithful=false correct=false: The answer includes unsupported claims about document ingestion from various sources, which is not mentioned in the context.
- **m04** (multi) In which scenarios is RAG particularly useful?
  - retrieved chunks: [4, 0, 3]
  - answer: RAG (Retrieval-Augmented Generation) is particularly useful in scenarios where: 1. **Frequently Changing Information**: It is ideal for situations where the information is dynamic and changes often, such as news articles, market data, or real-time events. 2. **Proprietary Data**: Companies can utili
  - judge: refused=false faithful=false correct=false: The answer includes claims not supported by the context, such as handling complex queries and the need for factual accuracy.
- **o01** (out_of_scope) Who invented Retrieval-Augmented Generation, and in what year?
  - retrieved chunks: [0, 3, 1]
  - answer: Retrieval-Augmented Generation (RAG) was introduced by researchers at Facebook AI Research (FAIR) in a paper published in 2020.
  - judge: refused=false faithful=false correct=false: The answer provides information not found in the context, which does not mention the inventors or the year of invention for RAG.
- **o03** (out_of_scope) How much does Pinecone cost per month?
  - retrieved chunks: [3]
  - answer: Pinecone's pricing can vary based on the specific plan and usage. As of my last update, Pinecone offers a pay-as-you-go model, which means costs can depend on factors such as the amount of data stored, the number of queries, and the level of performance required. For the most accurate and up-to-date
  - judge: refused=false faithful=false correct=false: The answer provides general information about Pinecone's pricing model not supported by the context, which contains no pricing details.
- **o04** (out_of_scope) How many dimensions do OpenAI's text-embedding-3-small vectors have?
  - retrieved chunks: [3, 1, 5]
  - answer: OpenAI's text-embedding-3-small vectors have 1536 dimensions.
  - judge: refused=false faithful=false correct=false: The answer provides a specific number of dimensions not supported by the context, which contains no information about embedding dimensions.
- **o05** (out_of_scope) What is the best chunk size to use for a RAG system?
  - retrieved chunks: [4, 5, 3]
  - answer: The best chunk size for a RAG (Retrieval-Augmented Generation) system can vary depending on several factors, including the nature of the documents being processed, the specific use case, and the retrieval and generation models being used. However, there are some general guidelines: 1. **Balance Betw
  - judge: refused=false faithful=false correct=false: The answer provides specific chunk size recommendations and guidelines not supported by the context, which does not mention chunk sizes.
