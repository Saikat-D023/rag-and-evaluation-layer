# Eval: step4-nuggets-vector-vs-rrf

Run 2026-12-02T12:55:40.341Z. 33 cases on `sample1.txt`, ranked over the eval user's corpus of 444 chunks (`sample1.txt` plus 11 distractor files). Each config retrieves its top 10; the answer uses the top 3. Relevance is judged once per question over the pooled top 10 of all configs (799 chunk x nugget decisions). Judge: `gpt-4o` (answer prompt v2, support prompt v1). Reproduce: `EVAL_LABEL=step4-nuggets-vector-vs-rrf pnpm evaluate`.

| Metric | vector | hybrid-rrf |
|---|---|---|
| Coverage@5 (share of nuggets supported by the top 5) | 0.982 | 1.000 |
| Coverage@10 | 1.000 | 1.000 |
| Recall@5 (share of pooled relevant chunks in the top 5) | 0.935 | 0.952 |
| Recall@10 | 1.000 | 0.982 |
| alpha-nDCG@10 (alpha=0.5) | 0.942 | 0.960 |
| Answer nugget recall | 1.000 | 1.000 |
| Faithfulness (non-refusals) | 75.0% (24/32) | 75.0% (24/32) |
| Correctness (answerable) | 89.3% (25/28) | 85.7% (24/28) |
| Refusal on out-of-scope | 20.0% (1/5) | 20.0% (1/5) |
| False refusal (answerable) | 0.0% (0/28) | 0.0% (0/28) |
| Retrieve + answer p50 / p95 | 2916 ms / 6031 ms | 2599 ms / 6287 ms |
| Unjudged cases | 0 | 0 |

## Per question

| Case | vector: cov@5 / α-nDCG@10 / answer nuggets | hybrid-rrf: cov@5 / α-nDCG@10 / answer nuggets |
|---|---|---|
| s01 | 1.00 / 0.99 / 1.00 | 1.00 / 0.99 / 1.00 |
| s02 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s03 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s04 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s05 | 1.00 / 0.95 / 1.00 | 1.00 / 0.94 / 1.00 |
| s06 | 1.00 / 0.90 / 1.00 | 1.00 / 0.90 / 1.00 |
| s07 | 1.00 / 0.92 / 1.00 | 1.00 / 1.00 / 1.00 |
| s08 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s09 | 1.00 / 0.89 / 1.00 | 1.00 / 0.92 / 1.00 |
| s10 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s11 | 1.00 / 0.95 / 1.00 | 1.00 / 1.00 / 1.00 |
| s12 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s13 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s14 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s15 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s16 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s17 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s18 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s19 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| s20 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| m01 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| m02 | 1.00 / 0.63 / 1.00 | 1.00 / 0.63 / 1.00 |
| m03 | 0.50 / 0.82 / 1.00 | 1.00 / 0.85 / 1.00 |
| m04 | 1.00 / 0.63 / 1.00 | 1.00 / 1.00 / 1.00 |
| m05 | 1.00 / 0.94 / 1.00 | 1.00 / 0.86 / 1.00 |
| o01 | refused=false | refused=false |
| o02 | refused=false | refused=false |
| o03 | refused=true | refused=true |
| o04 | refused=false | refused=false |
| o05 | refused=false | refused=false |
| f01 | 1.00 / 0.95 / 1.00 | 1.00 / 1.00 / 1.00 |
| f02 | 1.00 / 1.00 / 1.00 | 1.00 / 1.00 / 1.00 |
| f03 | 1.00 / 0.82 / 1.00 | 1.00 / 0.78 / 1.00 |
