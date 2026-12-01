import { nextJsConfig } from "@repo/eslint-config/next-js";

const routeBoundaries = [
  {
    group: ["wink-bm25-text-search"],
    message: "Retrieval and ranking live in @repo/rag-core. Call retrieveHybrid instead of re-ranking in a route.",
  },
  {
    group: ["**/packages/rag-core", "**/packages/rag-core/**"],
    message: "Import from \"@repo/rag-core\", not a relative path into the package.",
  },
];

const supabaseJsBoundary = {
  group: ["@supabase/supabase-js"],
  message:
    "Routes authenticate with \"@/utils/supabase/server\", read/write relational tables with Drizzle (\"@/db\"), and reach `documents`/match_documents only through @repo/rag-core.",
};

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...nextJsConfig,
  {
    files: ["app/api/**"],
    ignores: ["app/api/(auth)/signup/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [...routeBoundaries, supabaseJsBoundary] }],
    },
  },
  {
    files: ["app/api/(auth)/signup/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: routeBoundaries }],
    },
  },
  {
    files: ["app/api/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.name='setTimeout'][arguments.1.value>0]",
          message: "No timing hacks in route handlers. Await the promise that signals completion.",
        },
      ],
    },
  },
];
