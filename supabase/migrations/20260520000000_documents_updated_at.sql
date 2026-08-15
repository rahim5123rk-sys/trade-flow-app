-- Adds documents.updated_at + a BEFORE UPDATE trigger so the column tracks the
-- last edit time of each row. Enables the "Sort by last modified" option in
-- the documents list (hooks/useDocuments.ts). Until this migration is applied
-- the hook falls back to created_at via the HAS_UPDATED_AT flag, so flipping
-- the flag to true in code is the second step.

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Backfill existing rows so old documents have a usable updated_at value.
UPDATE public.documents
SET    updated_at = created_at
WHERE  updated_at IS NULL OR updated_at = '1970-01-01'::timestamptz;

CREATE OR REPLACE FUNCTION public.documents_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS documents_set_updated_at ON public.documents;
CREATE TRIGGER documents_set_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.documents_set_updated_at();

-- Useful index for the new sort column. Composite with company_id mirrors the
-- query shape used by useDocuments (eq company_id + order updated_at desc).
CREATE INDEX IF NOT EXISTS documents_company_updated_at_idx
  ON public.documents (company_id, updated_at DESC);
