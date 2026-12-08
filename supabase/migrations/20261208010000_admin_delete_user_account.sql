-- ============================================================
-- Admin-initiated account deletion, and a fix for the gap in the
-- existing self-service deletion.
--
-- Two things here.
--
-- 1. public.delete_user_account() keys off auth.uid(), so it can only ever
--    delete the caller. An admin removing someone else's account needs a
--    parameterised version.
--
-- 2. That existing cascade is INCOMPLETE. It covers job_activity, documents,
--    jobs, customers, profiles and companies, but not these company-scoped
--    tables added since it was written:
--
--      site_addresses       property addresses + tenant details
--      xero_connections     OAuth access/refresh TOKENS
--      xero_oauth_states    in-flight OAuth state
--      xero_invoice_sync    invoice sync mapping
--      xero_contact_sync    customer sync mapping
--      email_events         delivery/open tracking per document
--
--    So a user who deletes their account today leaves their Xero OAuth tokens
--    behind in the database. That is a GDPR erasure failure independent of
--    anything an admin does, which is why both functions are fixed together
--    rather than only adding the new one: there is now ONE cascade, and
--    delete_user_account() delegates to it.
--
-- Deletion order is children before parents, and every statement is guarded
-- with to_regclass so a table that does not exist in a given environment is
-- skipped rather than aborting the whole transaction. Reminders, notes,
-- job_parts, job_acceptance and document_tokens hang off jobs/documents/
-- profiles; they are deleted explicitly rather than relying on an
-- ON DELETE CASCADE that may or may not be configured.
--
-- processed_webhook_events is deliberately NOT touched: it is a global webhook
-- idempotency log, not user data, and clearing entries would let a replayed
-- webhook be processed twice.
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_delete_user_account(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_company_id uuid;
  v_role       text;
  v_email      text;
  v_deleted    jsonb := '{}'::jsonb;
  v_count      bigint;

  -- Company-scoped tables, children first.
  v_company_tables text[] := ARRAY[
    'job_activity',
    'email_events',
    'xero_invoice_sync',
    'xero_contact_sync',
    'xero_oauth_states',
    'xero_connections',
    'site_addresses',
    'documents',
    'jobs',
    'customers'
  ];
  v_table text;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required';
  END IF;

  SELECT company_id, role INTO v_company_id, v_role
    FROM profiles WHERE id = p_user_id;

  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;

  -- Rows keyed to the person rather than the company. Done first and
  -- unconditionally, because they must go whether or not a profile row
  -- survives and whether or not the person is an admin.
  IF to_regclass('public.reminders') IS NOT NULL THEN
    EXECUTE 'DELETE FROM reminders WHERE user_id = $1' USING p_user_id;
  END IF;
  IF to_regclass('public.notes') IS NOT NULL THEN
    EXECUTE 'DELETE FROM notes WHERE user_id = $1' USING p_user_id;
  END IF;

  -- A company admin owns the company's data, so removing them removes it all.
  -- A worker only removes themselves; the company carries on without them.
  IF v_role = 'admin' AND v_company_id IS NOT NULL THEN

    -- Grandchildren that key off jobs/documents rather than the company.
    IF to_regclass('public.job_parts') IS NOT NULL THEN
      EXECUTE 'DELETE FROM job_parts WHERE job_id IN (SELECT id FROM jobs WHERE company_id = $1)'
        USING v_company_id;
    END IF;
    IF to_regclass('public.job_acceptance') IS NOT NULL THEN
      EXECUTE 'DELETE FROM job_acceptance WHERE job_id IN (SELECT id FROM jobs WHERE company_id = $1)'
        USING v_company_id;
    END IF;
    IF to_regclass('public.document_tokens') IS NOT NULL THEN
      EXECUTE 'DELETE FROM document_tokens WHERE document_id IN (SELECT id FROM documents WHERE company_id = $1)'
        USING v_company_id;
    END IF;

    -- Other members' personal rows, before their profiles disappear.
    IF to_regclass('public.reminders') IS NOT NULL THEN
      EXECUTE 'DELETE FROM reminders WHERE user_id IN (SELECT id FROM profiles WHERE company_id = $1)'
        USING v_company_id;
    END IF;
    IF to_regclass('public.notes') IS NOT NULL THEN
      EXECUTE 'DELETE FROM notes WHERE user_id IN (SELECT id FROM profiles WHERE company_id = $1)'
        USING v_company_id;
    END IF;

    FOREACH v_table IN ARRAY v_company_tables LOOP
      IF to_regclass('public.' || v_table) IS NOT NULL THEN
        EXECUTE format('DELETE FROM %I WHERE company_id = $1', v_table) USING v_company_id;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        v_deleted := v_deleted || jsonb_build_object(v_table, v_count);
      END IF;
    END LOOP;

    -- Counters are keyed by compound strings like 'gas_cert_ref:<company_id>'.
    IF to_regclass('public.global_counters') IS NOT NULL THEN
      EXECUTE 'DELETE FROM global_counters WHERE key LIKE ''%'' || $1 || ''%'''
        USING v_company_id::text;
    END IF;

    -- Team members, then the company itself.
    EXECUTE 'DELETE FROM profiles WHERE company_id = $1 AND id <> $2'
      USING v_company_id, p_user_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    v_deleted := v_deleted || jsonb_build_object('team_profiles', v_count);

    -- auth.users rows for those team members, or they linger able to sign in
    -- with no profile — the "orphaned user" state the app has to defend
    -- against on every launch.
    DELETE FROM auth.users
     WHERE id IN (
       SELECT u.id FROM auth.users u
        LEFT JOIN profiles p ON p.id = u.id
        WHERE p.id IS NULL AND u.id <> p_user_id
          AND u.raw_user_meta_data->>'company_id' = v_company_id::text
     );

    EXECUTE 'DELETE FROM companies WHERE id = $1' USING v_company_id;
    v_deleted := v_deleted || jsonb_build_object('company', v_company_id);
  END IF;

  DELETE FROM profiles WHERE id = p_user_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_deleted := v_deleted || jsonb_build_object('profile', v_count);

  -- Full erasure.
  DELETE FROM auth.users WHERE id = p_user_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  v_deleted := v_deleted || jsonb_build_object('auth_user', v_count);

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'email', v_email,
    'role', v_role,
    'company_id', v_company_id,
    'deleted', v_deleted
  );
END;
$$;

-- Service role only. This erases other people's data, so it must never be
-- reachable from a signed-in client; the admin dashboard calls it through an
-- Edge Function that checks ALLOWED_ADMIN_IDS first.
REVOKE ALL ON FUNCTION public.admin_delete_user_account(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_delete_user_account(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.admin_delete_user_account(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user_account(uuid) TO service_role;

COMMENT ON FUNCTION public.admin_delete_user_account(uuid) IS
  'Full erasure of a user and, when they are a company admin, their company''s data. Service role only; called by the admin-delete-account Edge Function.';

-- ─────────────────────────────────────────────────────────────
-- Self-service deletion now delegates, so there is one cascade and the
-- missing-tables gap above is fixed for users deleting their own accounts too.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.delete_user_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  PERFORM public.admin_delete_user_account(v_user_id);
END;
$$;

COMMENT ON FUNCTION public.delete_user_account() IS
  'GDPR self-erasure for the calling user. Delegates to admin_delete_user_account so both paths share one cascade.';
