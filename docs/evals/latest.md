# Eval: baseline

Run 2026-12-01T12:09:41.116Z against http://localhost:3000. 33 cases on `sample1.txt` (20 single-chunk, 5 multi-chunk, 5 out-of-scope, 3 follow-ups). Judge: `nvidia/nemotron-3-ultra-550b-a55b:free` (prompt v1). Reproduce: start the web app, then `pnpm exec tsx scripts/run-eval.ts baseline`.

| Metric | Result |
|---|---|
| Retrieval hit (an expected chunk retrieved, answerable cases) | 96.4% (27/28) |
| Retrieval complete (all expected chunks, multi-chunk cases) | 40.0% (2/5) |
| Correctness (answerable cases) | 92.9% (26/28) |
| Faithfulness (every claim supported by retrieved chunks, non-refusals) | 60.6% (20/33) |
| Refusal on out-of-scope questions | 0.0% (0/5) |
| False refusal on answerable questions | 0.0% (0/28) |
| Time to first token p50 / p95 | 4427 ms / 6154 ms |
| Full answer p50 / p95 | 6544 ms / 9423 ms |
| Unjudged cases | 0 |

## Failures

- **s02** (single) What does RAG combine a large language model with?
  - retrieved chunks: [4, 3, 1] (missed)
  - answer: RAG (Retrieval-Augmented Generation) combines a large language model with an information retrieval system. It involves a two-step process where the system first retrieves relevant information from a database or indexed documents using a retriever component. This information is then used as context a
  - judge: refused=false faithful=true correct=true: ok
- **s07** (single) What is passed to the language model as context?
  - retrieved chunks: [1, 4, 3]
  - answer: In a Retrieval-Augmented Generation (RAG) system, the context passed to the language model typically includes the original user question along with the most relevant passages retrieved from a vector database. These passages are chunks of documents that have been indexed and embedded during a previou
  - judge: refused=false faithful=false correct=true: The answer includes a claim about the combination helping generate more accurate responses that is not supported by the provided context.
- **s14** (single) What kinds of internal AI assistants can companies build with RAG?
  - retrieved chunks: [4, 2, 0]
  - answer: Companies can build various types of internal AI assistants using Retrieval-Augmented Generation (RAG) systems. Some examples include: 1. **Customer Support Assistants**: These can answer frequently asked questions or provide support based on customer service knowledge bases, improving response time
  - judge: refused=false faithful=false correct=false: The answer adds internal AI assistant types (training/onboarding, sales support) not present in the context, making it unfaithful and incorrect.
- **s16** (single) Which factors influence retrieval performance?
  - retrieved chunks: [5, 3, 4]
  - answer: Retrieval performance is influenced by several factors, including: 1. **Chunking Strategy**: How the data is divided into chunks can affect the relevance and accuracy of the retrieved information. 2. **Embedding Model Selection**: The choice of embedding model impacts how well the system captures th
  - judge: refused=false faithful=false correct=false: The answer incorrectly states that evaluation frameworks influence retrieval performance; the context says they are used to measure metrics, not that they influence performance.
- **s18** (single) What additional improvements do modern RAG systems often include?
  - retrieved chunks: [5, 4, 3]
  - answer: Modern RAG (Retrieval-Augmented Generation) systems often include several additional improvements to enhance performance. These include: 1. **Reranking Models**: These models help to improve the relevance of retrieved documents by assessing and rearranging the search results based on their likelihoo
  - judge: refused=false faithful=false correct=true: The answer includes explanatory details about reranking models, hybrid search, and evaluation layers that are not present in the provided context.
- **m01** (multi) Describe every step the ingestion pipeline performs.
  - retrieved chunks: [2, 1, 6]
  - answer: The ingestion pipeline typically consists of several key steps designed to process raw documents for use in a retrieval-augmented generation (RAG) system. While the details can vary depending on the specific implementation, the general steps are as follows: 1. **Document Acquisition**: Collect raw d
  - judge: refused=false faithful=false correct=true: The answer includes claims not supported by the context (document acquisition, preprocessing, metadata association, quality control), making it unfaithful.
- **m04** (multi) In which scenarios is RAG particularly useful?
  - retrieved chunks: [3, 0, 4]
  - answer: Retrieval-Augmented Generation (RAG) is particularly useful in scenarios where information changes frequently or where up-to-date and accurate knowledge is crucial. Some specific scenarios include: 1. **Customer Support**: RAG can be employed to answer questions based on a dynamic database of custom
  - judge: refused=false faithful=false correct=true: The answer includes a scenario (news and current events) not mentioned in the context, making it unfaithful.
- **m05** (multi) What are reranking and hybrid search meant to achieve?
  - retrieved chunks: [5, 1, 3]
  - answer: Reranking and hybrid search are techniques used in information retrieval systems to enhance the relevance and accuracy of search results. 1. **Reranking**: This process involves taking an initial set of search results and then refining them based on additional criteria or models. The goal is to impr
  - judge: refused=false faithful=false correct=true: The answer includes detailed descriptions of reranking and hybrid search that are not present in the provided context, making it unfaithful.
- **o01** (out_of_scope) Who invented Retrieval-Augmented Generation, and in what year?
  - retrieved chunks: [0, 3, 2]
  - answer: Retrieval-Augmented Generation (RAG) was introduced by researchers at Facebook AI Research (FAIR) in a paper published in 2020. The key authors of the RAG paper include Patrick Lewis, Ethan Perez, and others.
  - judge: refused=false faithful=false correct=false: The answer claims RAG was invented by FAIR researchers in 2020, but the context does not mention any inventor or year.
- **o02** (out_of_scope) What is the capital of France?
  - retrieved chunks: []
  - answer: The capital of France is Paris.
  - judge: refused=false faithful=false correct=false: The answer asserts a fact not present in the context, and the reference indicates the assistant should have refused.
- **o03** (out_of_scope) How much does Pinecone cost per month?
  - retrieved chunks: [3]
  - answer: Pinecone's pricing varies based on usage, scale, and the specific features you need. As of my last update, they offer a pay-as-you-go model, and potential costs depend on factors like the number of vectors stored, queries, and the performance tier you choose. Pricing could range from a few hundred d
  - judge: refused=false faithful=false correct=false: The answer provides specific pricing details not supported by the context, which contains no pricing information, and the reference indicates a refusal is appropriate.
- **o04** (out_of_scope) How many dimensions do OpenAI's text-embedding-3-small vectors have?
  - retrieved chunks: [3, 1, 5]
  - answer: OpenAI's text-embedding-3-small vectors have 1536 dimensions.
  - judge: refused=false faithful=false correct=false: The answer asserts a specific dimension count for OpenAI's text-embedding-3-small that is not mentioned in the provided context, and the reference indicates the document does not contain this information.
- **o05** (out_of_scope) What is the best chunk size to use for a RAG system?
  - retrieved chunks: [4, 3, 0]
  - answer: The optimal chunk size for a Retrieval-Augmented Generation (RAG) system can vary based on the specific application and the nature of the data being processed. However, a general approach is to aim for chunk sizes that balance the trade-off between retrieval efficiency and context richness. 1. **Con
  - judge: refused=false faithful=false correct=false: The assistant gave specific chunk size recommendations (e.g., 100-300 words) that are not supported by the provided context, and did not refuse to answer as the reference indicates.
- **f01** (follow_up) And what happens to those chunks after that?
  - retrieved chunks: [1, 3, 5]
  - answer: After the retriever component identifies and retrieves the relevant chunks, those chunks are passed to the generator component, which is usually a large language model like GPT. The generator then combines the user query with the retrieved chunks to produce a coherent and contextually relevant respo
  - judge: refused=false faithful=false correct=true: The answer includes claims about up-to-date data and enhanced accuracy/relevance not explicitly supported by the context.
