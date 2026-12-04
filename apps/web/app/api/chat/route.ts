import { OpenAI } from "openai";
import { retrieveHybrid } from "@repo/rag-core";
import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { db } from "@/db";
import { chatSessions, chatMessages, profiles } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { GUEST_LIMITS, FREE_MODELS, guestMessageCount } from "@/utils/guest";
import {
  friendlyError,
  plural,
  retrievalStep,
  type PipelineStep,
} from "@/utils/pipeline";

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const {
      messages,
      sessionId: providedSessionId,
      steps: wantSteps,
      sources,
    } = await req.json();
    const scope: string[] = Array.isArray(sources)
      ? sources.filter((s): s is string => typeof s === "string").slice(0, 20)
      : [];

    const isGuest = user.is_anonymous === true;
    if (
      isGuest &&
      (await guestMessageCount(user.id)) >= GUEST_LIMITS.messages
    ) {
      return NextResponse.json(
        {
          error: `Guest limit reached: ${GUEST_LIMITS.messages} messages. Sign up to keep chatting.`,
        },
        { status: 429 },
      );
    }

    const profileRecord = isGuest
      ? null
      : await db.query.profiles.findFirst({
          where: eq(profiles.id, user.id),
        });
    const ownKey = !!profileRecord?.openrouterApiKey;
    const chatKey =
      profileRecord?.openrouterApiKey || process.env.OPENROUTER_API_KEY;

    if (!process.env.OPENAI_API_KEY || !chatKey) {
      return NextResponse.json(
        {
          error:
            "Server is missing OPENAI_API_KEY (embeddings) or OPENROUTER_API_KEY (chat).",
        },
        { status: 500 },
      );
    }

    const lastMessage = messages[messages.length - 1].content;

    // 1. Handle Session
    let sessionId = providedSessionId;
    if (!sessionId) {
      const [newSession] = await db
        .insert(chatSessions)
        .values({
          userId: user.id,
          title:
            lastMessage.slice(0, 50) + (lastMessage.length > 50 ? "..." : "") ||
            "New Chat",
        })
        .returning();
      if (!newSession) throw new Error("Failed to create chat session");
      sessionId = newSession.id;
    } else {
      // Verify session ownership
      const [session] = await db
        .select()
        .from(chatSessions)
        .where(
          and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, user.id)),
        )
        .limit(1);

      if (!session) {
        return NextResponse.json(
          { error: "Session not found or unauthorized" },
          { status: 404 },
        );
      }
    }

    // 2. Save User Message
    await db.insert(chatMessages).values({
      sessionId,
      role: "user",
      content: lastMessage,
    });

    const prepare = async (emit: (step: PipelineStep) => void) => {
      const contextResults = await retrieveHybrid(lastMessage, 3, user.id, {
        onStep: (s) => emit(retrievalStep(s, scope.length > 0)),
        sources: scope,
      });

      const contextText = contextResults
        .map(
          (c, i) =>
            `[${i + 1}] (${c.metadata?.source ?? "Unknown"}, chunk ${c.metadata?.chunkIndex ?? "?"})\n${c.content}`,
        )
        .join("\n\n");

      const citations = contextResults.map((c, i) => ({
        n: i + 1,
        id: c.id,
        source: c.metadata?.source || "Unknown",
        chunkIndex: c.metadata?.chunkIndex,
        snippet: c.content.slice(0, 600),
        similarity: c.similarity,
        foundBy: c.foundBy,
      }));

      const completionMessages = [
        {
          role: "system" as const,
          content: `You are a helpful and intelligent AI assistant.
          Respond to the user naturally and directly. If numbered context passages from the user's documents are provided, use them to inform your answer. Every sentence that uses information from a passage MUST end with that passage's number in square brackets, for example: "She works at Finlytics [1]. She knows Go and Kafka [2]." Use only the numbers shown below and never invent sources.
          ${scope.length > 0 ? `The user has scoped this question to these documents: ${scope.join(", ")}. Treat them as the documents the question is about (for example, "me" in a resume refers to its owner).` : ""}
          If the context is empty or irrelevant to the user's question, answer from your own general knowledge and do not cite.

          CONTEXT:
          ${contextText}`,
        },
        ...messages,
      ];

      emit({
        id: "generate",
        status: "active",
        detail:
          contextResults.length > 0
            ? `Sending ${plural(contextResults.length, "chunk")} (${contextText.length.toLocaleString()} chars) + your question to an OpenRouter free model${ownKey ? " (your key)" : ""}`
            : "No matching chunks, so answering from the model's general knowledge",
      });
      const generateStartedAt = Date.now();

      const openrouter = new OpenAI({
        apiKey: chatKey,
        baseURL: "https://openrouter.ai/api/v1",
      });
      const stream = (await openrouter.chat.completions.create({
        model: FREE_MODELS[0],
        models: FREE_MODELS,
        messages: completionMessages,
        stream: true,
      } as OpenAI.Chat.ChatCompletionCreateParamsStreaming)) as AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
      let model = FREE_MODELS[0]!;

      const chunks = stream[Symbol.asyncIterator]();
      const first = await chunks.next();
      if (!first.done && first.value.model) model = first.value.model;
      emit({
        id: "generate",
        status: "done",
        detail: `${model} started answering`,
        ms: Date.now() - generateStartedAt,
      });
      return { citations, model, chunks, first };
    };

    const pump = async (
      controller: ReadableStreamDefaultController<Uint8Array>,
      { citations, model, chunks, first }: Awaited<ReturnType<typeof prepare>>,
    ) => {
      const metadataStr = JSON.stringify({ citations, sessionId, model });
      controller.enqueue(encoder.encode(`metadata:${metadataStr}\n\n`));

      let fullAssistantMessage = "";
      for (let next = first; !next.done; next = await chunks.next()) {
        const content = next.value.choices[0]?.delta?.content || "";
        fullAssistantMessage += content;
        controller.enqueue(encoder.encode(content));
      }

      try {
        await db.insert(chatMessages).values({
          sessionId,
          role: "assistant",
          content: fullAssistantMessage,
          metadata: { citations, model },
        });
      } catch (error: unknown) {
        const err = error as { message?: string };
        console.error("Failed to save assistant message", err.message);
      }
    };

    const encoder = new TextEncoder();

    if (!wantSteps) {
      const prepared = await prepare(() => {});
      return new Response(
        new ReadableStream({
          async start(controller) {
            await pump(controller, prepared);
            controller.close();
          },
        }),
      );
    }

    return new Response(
      new ReadableStream({
        async start(controller) {
          let closed = false;
          const emit = (step: PipelineStep) => {
            if (!closed)
              controller.enqueue(
                encoder.encode(`step:${JSON.stringify(step)}\n\n`),
              );
          };
          try {
            await pump(controller, await prepare(emit));
          } catch (error: unknown) {
            console.error("CHAT ERROR:", error);
            controller.enqueue(
              encoder.encode(
                `error:${JSON.stringify({ error: friendlyError(error, { ownKey }) })}\n\n`,
              ),
            );
          }
          closed = true;
          controller.close();
        },
      }),
    );
  } catch (error: unknown) {
    console.error("CHAT ERROR:", error);
    const message = friendlyError(error);
    return NextResponse.json(
      { error: message, details: error },
      { status: 500 },
    );
  }
}
