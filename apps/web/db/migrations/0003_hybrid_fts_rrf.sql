ALTER TABLE "documents" ADD COLUMN "fts" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', coalesce(content, ''))) STORED;--> statement-breakpoint
CREATE INDEX "documents_fts_idx" ON "documents" USING gin ("fts");--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.match_documents_fts(query_text text, match_count integer, p_user_id uuid)
 RETURNS TABLE(id text, content text, metadata jsonb, rank real)
 LANGUAGE sql
 STABLE
 SET search_path = public, extensions
AS $function$
  WITH q AS (
    SELECT to_tsquery(
      'simple',
      string_agg('''' || replace(replace(lexeme, '\', '\'), '''', '''''') || '''', ' | ')
    ) AS query
    FROM unnest(to_tsvector('english', query_text))
  )
  SELECT d.id, d.content, d.metadata, ts_rank(d.fts, q.query) AS rank
  FROM documents d, q
  WHERE q.query IS NOT NULL
    AND d.user_id = p_user_id
    AND d.fts @@ q.query
  ORDER BY rank DESC, d.id
  LIMIT match_count;
$function$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.match_documents_fts(text, integer, uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.match_documents_fts(text, integer, uuid) TO service_role;
