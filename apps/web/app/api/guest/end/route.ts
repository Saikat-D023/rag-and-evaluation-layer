import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { deleteGuests } from "@/utils/guest";

export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user.is_anonymous) {
    return NextResponse.json(
      { error: "Only guest workspaces can be ended here." },
      { status: 403 },
    );
  }

  await deleteGuests([user.id]);
  await supabase.auth.signOut();
  return NextResponse.json({ deleted: true });
}
