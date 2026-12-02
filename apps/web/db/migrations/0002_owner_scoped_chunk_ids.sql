UPDATE "public"."documents"
SET "id" = "user_id"::text || ':' || "id"
WHERE "user_id" IS NOT NULL
  AND "id" NOT LIKE "user_id"::text || ':%';
