import { OpenAI } from "openai";
import { retrieveHybrid } from "@repo/rag-core";
import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { db } from "@/db";
import { chatSessions, chatMessages, profiles } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { GUEST_LIMITS, GUEST_MODELS, guestMessageCount } from "@/utils/guest";

// Local OpenAI instances will be created using the provided user apiKey

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { messages, sessionId: providedSessionId } = await req.json();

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
    const apiKey = profileRecord?.openaiApiKey || null;

    if (!apiKey && !process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "OpenAI API key is required. Please set it in the Settings." },
        { status: 400 },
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

    // 3. Get the facts using your Hybrid logic
    const contextResults = (await retrieveHybrid(
      lastMessage,
      3,
      user.id,
      apiKey || undefined,
    )) as Array<{
      id: string;
      content: string;
      metadata?: { source?: string; chunkIndex?: number };
    }>;

    // 4. Format context and extract citation metadata
    const contextText = contextResults
      .map((c) => `[ID: ${c.id}] Content: ${c.content}`)
      .join("\n\n");

    const citations = contextResults.map((c) => ({
      id: c.id,
      source: c.metadata?.source || "Unknown",
      chunkIndex: c.metadata?.chunkIndex,
    }));

    // 5. Create a Stream
    const completionMessages = [
      {
        role: "system" as const,
        content: `You are a helpful and intelligent AI assistant.
          Respond to the user naturally and directly. If context from documents is provided, use it to inform your answers and provide specific citations.
          But if the context is empty or irrelevant to the user's question, freely answer the question using your own general knowledge.

          CONTEXT:
          ${contextText}`,
      },
      ...messages,
    ];

    let model = "gpt-4o-mini";
    let stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk> | null =
      null;
    if (isGuest && process.env.OPENROUTER_API_KEY) {
      try {
        const openrouter = new OpenAI({
          apiKey: process.env.OPENROUTER_API_KEY,
          baseURL: "https://openrouter.ai/api/v1",
        });
        stream = await openrouter.chat.completions.create({
          model: GUEST_MODELS[0],
          models: GUEST_MODELS,
          messages: completionMessages,
          stream: true,
        } as OpenAI.Chat.ChatCompletionCreateParamsStreaming);
        model = GUEST_MODELS[0]!;
      } catch (error: unknown) {
        const status = (error as { status?: number }).status;
        console.warn(
          `[chat] free guest models unavailable (${status ?? "error"}), falling back to gpt-4o-mini`,
        );
      }
    }
    if (!stream) {
      const openai = new OpenAI({
        apiKey: apiKey || process.env.OPENAI_API_KEY,
      });
      stream = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: completionMessages,
        stream: true,
      });
    }

    const chunks = stream[Symbol.asyncIterator]();
    const first = await chunks.next();
    if (!first.done && first.value.model) model = first.value.model;

    // 6. Return as a ReadableStream and save Assistant message when done
    const encoder = new TextEncoder();
    const customStream = new ReadableStream({
      async start(controller) {
        // Send citations and sessionId first so the UI knows
        const metadataStr = JSON.stringify({ citations, sessionId, model });
        controller.enqueue(encoder.encode(`metadata:${metadataStr}\n\n`));

        let fullAssistantMessage = "";

        for (let next = first; !next.done; next = await chunks.next()) {
          const content = next.value.choices[0]?.delta?.content || "";
          fullAssistantMessage += content;
          controller.enqueue(encoder.encode(content));
        }

        // Save Assistant Message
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

        controller.close();
      },
    });

    return new Response(customStream);
  } catch (error: unknown) {
    console.error("CHAT ERROR:", error);
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: message, details: error },
      { status: 500 },
    );
  }
}
