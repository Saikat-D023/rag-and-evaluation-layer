import { NextResponse } from "next/server";
import { buildKeywordGraph } from "@repo/rag-core";
import { createClient } from "@/utils/supabase/server";

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const source = new URL(req.url).searchParams.get("source");
  if (!source) {
    return NextResponse.json({ error: "Missing ?source=" }, { status: 400 });
  }

  try {
    const graph = await buildKeywordGraph(user.id, source);
    if (!graph) {
      return NextResponse.json(
        { error: "Document not found" },
        { status: 404 },
      );
    }
    return NextResponse.json({ source, ...graph });
  } catch (error: unknown) {
    console.error("[documents/graph]:", error);
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
