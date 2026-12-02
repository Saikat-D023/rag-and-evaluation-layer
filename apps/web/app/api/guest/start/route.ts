import { NextResponse } from "next/server";
import { seedSampleDocument } from "@repo/rag-core";
import { createClient } from "@/utils/supabase/server";

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user: current },
  } = await supabase.auth.getUser();

  if (current && !current.is_anonymous) {
    return NextResponse.json(
      { error: "Already signed in. Sign out to start a guest session." },
      { status: 409 },
    );
  }
  if (current) {
    return NextResponse.json({ userId: current.id, resumed: true });
  }

  const { data, error } = await supabase.auth.signInAnonymously();
  if (error || !data.user) {
    console.error("[guest/start] anonymous sign-in failed:", error?.message);
    return NextResponse.json(
      { error: "Guest mode is unavailable right now." },
      { status: 503 },
    );
  }

  try {
    const chunks = await seedSampleDocument(data.user.id);
    return NextResponse.json({ userId: data.user.id, sampleChunks: chunks });
  } catch (error: unknown) {
    console.error("[guest/start] seeding sample document failed:", error);
    return NextResponse.json(
      { error: "Could not prepare the guest workspace." },
      { status: 500 },
    );
  }
}
