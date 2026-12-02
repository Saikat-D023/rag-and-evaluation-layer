import { and, count, countDistinct, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatMessages, chatSessions, documents, profiles } from "@/db/schema";
import { SAMPLE_DOCUMENT_SOURCE } from "@repo/rag-core";

export const GUEST_LIMITS = { messages: 20, uploads: 3, chunks: 200 } as const;
export const GUEST_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
];
export const GUEST_IDLE_HOURS = 24;

export async function guestMessageCount(userId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(chatMessages)
    .innerJoin(chatSessions, eq(chatSessions.id, chatMessages.sessionId))
    .where(and(eq(chatSessions.userId, userId), eq(chatMessages.role, "user")));
  return row?.n ?? 0;
}

export async function guestDocumentUsage(userId: string) {
  const [row] = await db
    .select({
      chunks: count(),
      uploads: countDistinct(sql`${documents.metadata}->>'source'`),
    })
    .from(documents)
    .where(
      and(
        eq(documents.userId, userId),
        ne(sql`${documents.metadata}->>'source'`, SAMPLE_DOCUMENT_SOURCE),
      ),
    );
  return { chunks: row?.chunks ?? 0, uploads: row?.uploads ?? 0 };
}

export async function deleteGuests(userIds: string[]) {
  if (userIds.length === 0) return 0;
  await db.transaction(async (tx) => {
    await tx.delete(profiles).where(inArray(profiles.id, userIds));
    await tx.execute(
      sql`DELETE FROM auth.users WHERE is_anonymous AND id IN (${sql.join(
        userIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`,
    );
  });
  return userIds.length;
}

export async function staleGuestIds() {
  const rows = await db.execute<{ id: string }>(sql`
    SELECT u.id
    FROM auth.users u
    LEFT JOIN public.chat_sessions s ON s.user_id = u.id
    LEFT JOIN public.chat_messages m ON m.session_id = s.id
    WHERE u.is_anonymous
    GROUP BY u.id
    HAVING greatest(max(u.created_at), max(u.last_sign_in_at), max(m.created_at::timestamptz))
      < now() - make_interval(hours => ${GUEST_IDLE_HOURS})
  `);
  return rows.map((r) => r.id);
}
