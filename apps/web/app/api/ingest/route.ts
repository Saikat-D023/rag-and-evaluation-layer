import {
  CHUNK_MAX_CHARS,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  processTextIntoChunks,
  syncChunksWithEmbeddings,
} from "@repo/rag-core";
import { NextResponse } from "next/server";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { createClient } from "@/utils/supabase/server";
import { GUEST_LIMITS, guestDocumentUsage } from "@/utils/guest";
import { friendlyError, plural } from "@/utils/pipeline";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DOC_CHARS = 150_000;
const TOO_LARGE_TITLE = "Go to Notebooklm";
const TOO_LARGE_MESSAGE =
  "This doc is too large for gpt-4o-mini and we will not use high end llm for a free resume project , go somewhere else ";

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    const isGuest = user.is_anonymous === true;
    const guestUsage = isGuest ? await guestDocumentUsage(user.id) : null;
    if (guestUsage && guestUsage.uploads >= GUEST_LIMITS.uploads) {
      return NextResponse.json(
        {
          error: `Guest limit reached: ${GUEST_LIMITS.uploads} uploads. Sign up to add more documents.`,
        },
        { status: 429 },
      );
    }

    if (!file)
      return NextResponse.json({ error: "No file provided" }, { status: 400 });

    if (file.size > MAX_FILE_BYTES)
      return NextResponse.json(
        { title: TOO_LARGE_TITLE, error: TOO_LARGE_MESSAGE },
        { status: 413 },
      );

    const startedAt = Date.now();
    const buffer = Buffer.from(await file.arrayBuffer());
    let text = "";
    const fileName = file.name;
    const lower = fileName.toLowerCase();
    const format = lower.endsWith(".pdf")
      ? "PDF"
      : lower.endsWith(".docx") || lower.endsWith(".doc")
        ? "Word"
        : "plain text";

    if (lower.endsWith(".pdf")) {
      const parser = new PDFParse({ data: new Uint8Array(buffer) });
      try {
        const data = await parser.getText();
        text = data.text;
      } finally {
        await parser.destroy();
      }
    } else if (format === "Word") {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else {
      text = await file.text();
    }

    if (!text.trim())
      return NextResponse.json(
        { error: "Could not extract text from file" },
        { status: 400 },
      );

    if (text.length > MAX_DOC_CHARS)
      return NextResponse.json(
        { title: TOO_LARGE_TITLE, error: TOO_LARGE_MESSAGE },
        { status: 413 },
      );

    const readMs = Date.now() - startedAt;
    const chunkStartedAt = Date.now();
    const chunks = processTextIntoChunks(text, fileName);
    const chunkMs = Date.now() - chunkStartedAt;
    if (guestUsage && guestUsage.chunks + chunks.length > GUEST_LIMITS.chunks) {
      return NextResponse.json(
        {
          error: `Guest limit reached: this file needs ${chunks.length} chunks and guests get ${GUEST_LIMITS.chunks} in total (${guestUsage.chunks} used). Sign up for more space.`,
        },
        { status: 413 },
      );
    }

    const message = `Successfully indexed ${chunks.length} chunks.`;

    if (!req.headers.get("accept")?.includes("application/x-ndjson")) {
      await syncChunksWithEmbeddings(chunks, user.id);
      return NextResponse.json({ success: true, message });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const emit = (event: Record<string, unknown>) =>
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        emit({
          type: "step",
          id: "read",
          status: "done",
          detail: `${format}, ${text.length.toLocaleString()} characters extracted`,
          ms: readMs,
        });
        emit({
          type: "step",
          id: "chunk",
          status: "done",
          detail: `${plural(chunks.length, "chunk")} of up to ${CHUNK_MAX_CHARS} characters, 1-sentence overlap`,
          ms: chunkMs,
        });
        emit({
          type: "step",
          id: "embed",
          status: "active",
          done: 0,
          total: chunks.length,
        });
        try {
          const embedStartedAt = Date.now();
          let saveStartedAt = Date.now();
          await syncChunksWithEmbeddings(chunks, user.id, (p) => {
            if (p.stage === "embedding") {
              emit({
                type: "step",
                id: "embed",
                status: p.done === p.total ? "done" : "active",
                done: p.done,
                total: p.total,
                detail: `${p.done}/${plural(p.total, "chunk")} → ${EMBEDDING_DIMENSIONS}-dim vectors (${EMBEDDING_MODEL})`,
                ms: Date.now() - embedStartedAt,
              });
            } else {
              saveStartedAt = Date.now();
              emit({ type: "step", id: "save", status: "active" });
            }
          });
          emit({
            type: "step",
            id: "save",
            status: "done",
            detail: `${plural(chunks.length, "row")} written to your private index (vector + full-text)`,
            ms: Date.now() - saveStartedAt,
          });
          emit({ type: "done", message, chunks: chunks.length });
        } catch (error: unknown) {
          console.error("[Ingest Error]:", error);
          emit({
            type: "error",
            error: friendlyError(error),
          });
        }
        controller.close();
      },
    });
    return new Response(stream, {
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
    });
  } catch (error: unknown) {
    console.error("[Ingest Error]:", error);
    const errMessage = friendlyError(error);
    return NextResponse.json(
      { error: errMessage, details: error },
      { status: 500 },
    );
  }
}
