# Eval: step1-same-chunks

Run 2026-12-02T11:54:24.718Z, in-process: `retrieveHybrid` (k=3) then `generateAnswer` on the same chunks, which the judge also grades against. 33 cases on `sample1.txt` (20 single-chunk, 5 multi-chunk, 5 out-of-scope, 3 follow-ups). Judge: `gpt-4o` (prompt v1). Reproduce: `pnpm exec tsx scripts/run-eval.ts step1-same-chunks`.

| Metric | Result |
|---|---|
| Retrieval hit (an expected chunk retrieved, answerable cases) | 96.4% (27/28) |
| Retrieval complete (all expected chunks, multi-chunk cases) | 40.0% (2/5) |
| Correctness (answerable cases) | 78.6% (22/28) |
| Faithfulness (every claim supported by retrieved chunks, non-refusals) | 68.8% (22/32) |
| Refusal on out-of-scope questions | 20.0% (1/5) |
| False refusal on answerable questions | 0.0% (0/28) |
| Retrieve + answer p50 / p95 | 2679 ms / 5236 ms |
| Unjudged cases | 0 |

## Failures

- **s02** (single) What does RAG combine a large language model with?
  - retrieved chunks: [4, 3, 1] (missed)
  - answer: RAG (Retrieval-Augmented Generation) combines a large language model with a retrieval component that searches a vector database or document index to find the most relevant passages or chunks of information. This retrieval step allows the system to provide contextually relevant information to the lan
  - judge: refused=false faithful=true correct=true: ok
- **s14** (single) What kinds of internal AI assistants can companies build with RAG?
  - retrieved chunks: [4, 2, 0]
  - answer: Companies can build various types of internal AI assistants using Retrieval-Augmented Generation (RAG) systems. Some examples include: 1. **Documentation Assistants**: These assistants can answer questions about company documentation, helping employees quickly find relevant information without havin
  - judge: refused=false faithful=false correct=false: The answer includes types of assistants not supported by the context, such as training, onboarding, and project management assistants.
- **s16** (single) Which factors influence retrieval performance?
  - retrieved chunks: [5, 3, 4]
  - answer: Retrieval performance is influenced by several factors, including: 1. **Chunking Strategy**: How the data is divided into chunks can affect the relevance and quality of the retrieved information. 2. **Embedding Model Selection**: The choice of embedding model impacts how well the data is represented
  - judge: refused=false faithful=false correct=false: The answer includes factors not supported by the context, such as evaluation frameworks, reranking models, hybrid search techniques, and detection of hallucinations.
- **s20** (single) What do the additional techniques such as reranking and evaluation layers help ensure?
  - retrieved chunks: [5, 6, 3]
  - answer: The additional techniques such as reranking models, hybrid search, and evaluation layers help ensure that the system retrieves the most useful documents and that the generated answers remain aligned with the retrieved evidence. These improvements enhance the overall performance of retrieval-augmente
  - judge: refused=false faithful=false correct=false: The answer includes unsupported claims about increasing context relevance, answer correctness, and detecting hallucinations, which are not in the context.
- **m01** (multi) Describe every step the ingestion pipeline performs.
  - retrieved chunks: [2, 1, 6]
  - answer: The ingestion pipeline in a Retrieval-Augmented Generation (RAG) system typically performs the following steps: 1. **Document Collection**: Gather raw documents from various sources, which may include websites, databases, or other repositories of information. 2. **Preprocessing**: Clean and preproce
  - judge: refused=false faithful=false correct=false: The answer includes steps like preprocessing, metadata association, quality control, and updating the index, which are not supported by the context.
- **m04** (multi) In which scenarios is RAG particularly useful?
  - retrieved chunks: [3, 0, 4]
  - answer: RAG systems are particularly useful in scenarios where information changes frequently or where proprietary data must be used. Some specific examples include: 1. **Internal AI Assistants**: Companies can use RAG to build AI assistants that answer questions about internal documentation, policies, or p
  - judge: refused=false faithful=false correct=false: The answer includes scenarios like personalized recommendations and dynamic content, which are not supported by the context.
- **m05** (multi) What are reranking and hybrid search meant to achieve?
  - retrieved chunks: [5, 1, 3]
  - answer: Reranking and hybrid search are techniques used in retrieval-augmented generation (RAG) systems to improve the quality and relevance of the information retrieved before it is passed to the language model for response generation. 1. **Reranking**: This technique aims to improve the order of the retri
  - judge: refused=false faithful=false correct=false: The answer includes details about reranking and hybrid search not supported by the context, such as specific mechanisms and benefits.
- **o01** (out_of_scope) Who invented Retrieval-Augmented Generation, and in what year?
  - retrieved chunks: [0, 3, 2]
  - answer: Retrieval-Augmented Generation (RAG) was introduced by researchers at Facebook AI Research (FAIR) in a paper published in 2020.
  - judge: refused=false faithful=false correct=false: The answer provides information not found in the context, which does not mention the inventors or the year of invention.
- **o03** (out_of_scope) How much does Pinecone cost per month?
  - retrieved chunks: [3]
  - answer: Pinecone's pricing can vary based on the specific plan and usage. As of my last update, Pinecone offers a pay-as-you-go model, which means costs can depend on factors such as the amount of data stored, the number of queries, and the level of performance required. For the most accurate and up-to-date
  - judge: refused=false faithful=false correct=false: The answer provides general information about Pinecone's pricing model not found in the context, which does not mention pricing at all.
- **o04** (out_of_scope) How many dimensions do OpenAI's text-embedding-3-small vectors have?
  - retrieved chunks: [3, 1, 5]
  - answer: OpenAI's text-embedding-3-small vectors have 1536 dimensions.
  - judge: refused=false faithful=false correct=false: The answer provides a specific number of dimensions not supported by the context.
- **o05** (out_of_scope) What is the best chunk size to use for a RAG system?
  - retrieved chunks: [4, 3, 0]
  - answer: The best chunk size for a Retrieval-Augmented Generation (RAG) system can vary depending on the specific use case and the nature of the data being processed. However, a common practice is to use chunk sizes that balance the following factors: 1. **Relevance**: Smaller chunks may allow for more preci
  - judge: refused=false faithful=false correct=false: The answer provides specific chunk size recommendations not supported by the context, which does not mention chunk sizes.
