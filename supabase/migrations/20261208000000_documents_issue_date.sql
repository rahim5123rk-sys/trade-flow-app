-- Persist the date an invoice or quote was issued.
--
-- Bug: there was no issue-date column at all. The create screens generated
-- `new Date()` at PDF-render time and passed it straight into the template, so
-- the issue date was always "now" — opening a three-month-old invoice and
-- saving it, or merely re-previewing its PDF, stamped today's date onto it.
-- Accounting records silently re-dated themselves.
--
-- Stored as text to match the existing `expiry_date` column, which already
-- holds a human-formatted date ("1 August 2026") that the app parses with
-- parseDueDateMs. A date type here would be better practice but would make the
-- two date columns on one row behave differently, which is worse.
--
-- Nullable and additive: older app builds that never write it keep working, and
-- the client falls back to created_at when it is null, so historical documents
-- show the date they were really raised.

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS issue_date text;

COMMENT ON COLUMN public.documents.issue_date IS
  'Human-formatted issue date ("1 August 2026"), matching expiry_date. Null for rows created before this column existed; clients fall back to created_at.';
