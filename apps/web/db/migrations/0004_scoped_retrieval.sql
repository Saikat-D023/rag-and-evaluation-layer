CREATE OR REPLACE FUNCTION public.match_documents_scoped(query_embedding vector, match_count integer, p_user_id uuid, p_sources text[])
 RETURNS TABLE(id text, content text, metadata jsonb, similarity double precision)
 LANGUAGE sql
 STABLE
 SET search_path = public, extensions
AS $function$
  SELECT d.id, d.content, d.metadata, 1 - (d.embedding <=> query_embedding) AS similarity
  FROM documents d
  WHERE d.user_id = p_user_id
    AND d.metadata->>'source' = ANY(p_sources)
  ORDER BY d.embedding <=> query_embedding
  LIMIT match_count;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.match_documents_fts_scoped(query_text text, match_count integer, p_user_id uuid, p_sources text[])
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
    AND d.metadata->>'source' = ANY(p_sources)
    AND d.fts @@ q.query
  ORDER BY rank DESC, d.id
  LIMIT match_count;
$function$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.match_documents_scoped(vector, integer, uuid, text[]) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.match_documents_fts_scoped(text, integer, uuid, text[]) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.match_documents_scoped(vector, integer, uuid, text[]) TO service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.match_documents_fts_scoped(text, integer, uuid, text[]) TO service_role;
