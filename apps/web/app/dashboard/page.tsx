import { CHUNK_MAX_CHARS, EMBEDDING_MODEL } from "@repo/rag-core";
import { createClient } from "@/utils/supabase/server";
import { FREE_MODELS } from "@/utils/guest";
import ChatClient from "./chat-client";

export default async function DashboardPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <main className="h-screen w-full bg-[#F2F4EC] overflow-hidden text-black font-sans">
      <ChatClient
        userEmail={user?.email || null}
        isGuest={user?.is_anonymous === true}
        guestId={user?.is_anonymous ? user.id.slice(0, 8) : null}
        engine={{
          chatModels: FREE_MODELS,
          embeddingModel: EMBEDDING_MODEL,
          chunkChars: CHUNK_MAX_CHARS,
        }}
      />
    </main>
  );
}
