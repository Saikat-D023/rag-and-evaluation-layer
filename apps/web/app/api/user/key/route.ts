import { createClient } from "@/utils/supabase/server";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

const OPENROUTER_KEY = /^sk-or-[A-Za-z0-9_-]{20,200}$/;

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const profileRecord = await db.query.profiles.findFirst({
      where: eq(profiles.id, user.id),
    });
    const key = profileRecord?.openrouterApiKey;

    return NextResponse.json({
      vendor: "openrouter",
      hasKey: !!key,
      last4: key ? key.slice(-4) : null,
    });
  } catch (error) {
    console.error("[GET /api/user/key error]:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (user.is_anonymous) {
      return NextResponse.json(
        { error: "Guests can't save an API key. Sign up to use your own key." },
        { status: 403 },
      );
    }

    const body = await req.json().catch(() => ({}));
    const apiKey: unknown = body.apiKey;

    if (typeof apiKey !== "string") {
      return NextResponse.json(
        { error: "Invalid API Key format" },
        { status: 400 },
      );
    }

    const trimmed = apiKey.trim();
    if (trimmed !== "") {
      if (!OPENROUTER_KEY.test(trimmed)) {
        return NextResponse.json(
          {
            error:
              'Only OpenRouter keys are supported. They start with "sk-or-" (openrouter.ai/settings/keys).',
          },
          { status: 400 },
        );
      }
      const check = await fetch("https://openrouter.ai/api/v1/key", {
        headers: { Authorization: `Bearer ${trimmed}` },
      }).catch(() => null);
      if (!check) {
        return NextResponse.json(
          { error: "Could not reach OpenRouter to verify the key. Try again." },
          { status: 502 },
        );
      }
      if (check.status === 401 || check.status === 403) {
        return NextResponse.json(
          { error: "OpenRouter rejected this key." },
          { status: 400 },
        );
      }
    }

    await db
      .update(profiles)
      .set({ openrouterApiKey: trimmed || null })
      .where(eq(profiles.id, user.id));

    return NextResponse.json({
      success: true,
      hasKey: !!trimmed,
      last4: trimmed ? trimmed.slice(-4) : null,
    });
  } catch (error) {
    console.error("[POST /api/user/key error]:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
