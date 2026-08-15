-- Backfill documents.updated_at from created_at for rows that existed before
-- the column was added. The trigger from the previous migration would
-- otherwise rewrite updated_at to now() during the UPDATE, defeating the
-- backfill — so we disable it for the one statement and re-enable after.

ALTER TABLE public.documents DISABLE TRIGGER documents_set_updated_at;

UPDATE public.documents
SET    updated_at = created_at
WHERE  updated_at >= '2026-05-20 19:00:00+00'::timestamptz
  AND  created_at < '2026-05-20 19:00:00+00'::timestamptz;

ALTER TABLE public.documents ENABLE TRIGGER documents_set_updated_at;
