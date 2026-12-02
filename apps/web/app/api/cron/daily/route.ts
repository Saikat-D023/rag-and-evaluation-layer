import { NextResponse } from "next/server";
import { deleteGuests, staleGuestIds } from "@/utils/guest";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const stale = await staleGuestIds();
  const deleted = await deleteGuests(stale);
  console.log(`[cron/daily] deleted ${deleted} idle guest workspaces`);
  return NextResponse.json({ deletedGuests: deleted });
}
