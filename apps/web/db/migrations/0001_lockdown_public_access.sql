ALTER TABLE "public"."profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."documents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."chat_sessions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."chat_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."evaluation_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "public"."query_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.match_documents(vector, double precision, integer) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.match_documents(vector, double precision, integer, uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.match_documents(vector, double precision, integer) TO service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.match_documents(vector, double precision, integer, uuid) TO service_role;
--> statement-breakpoint
ALTER FUNCTION public.match_documents(vector, double precision, integer) SET search_path = public, extensions;
--> statement-breakpoint
ALTER FUNCTION public.match_documents(vector, double precision, integer, uuid) SET search_path = public, extensions;
--> statement-breakpoint
ALTER FUNCTION public.handle_new_user() SET search_path = '';
