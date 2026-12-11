-- ============================================
-- API keys, for connecting an AI assistant to GasPilot
--
-- The existing document-create function authenticates with a Supabase user
-- access token. That is right for the app and useless for an assistant: the
-- token expires in about an hour, so anything holding one stops working by
-- itself overnight. An assistant needs a credential the engineer creates once.
--
-- Design notes:
--
--  * The raw key is never stored. Only a SHA-256 hash and the first few
--    characters, which are what the app shows in the list so a key can be
--    recognised without being readable. A leaked database gives an attacker
--    nothing they can send.
--  * The key carries a company and a user, so everything an assistant creates
--    is attributable and lands under the right company's RLS.
--  * Revocation is a timestamp rather than a delete, so last_used_at survives
--    and an engineer can see that a key they revoked had been in use.
-- ============================================

CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- What the engineer called it: "Claude on my laptop".
  name text NOT NULL,

  -- First 12 characters, e.g. "gp_live_a1b2". Shown in the app; not a secret.
  key_prefix text NOT NULL,
  -- SHA-256 hex of the whole key. The only copy the server keeps.
  key_hash text NOT NULL UNIQUE,

  -- 'read' and 'write'. A read-only key is useful for an assistant that should
  -- answer questions about the diary without being able to raise invoices.
  scopes text[] NOT NULL DEFAULT ARRAY['read', 'write'],

  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_keys_hash_idx ON public.api_keys (key_hash)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS api_keys_company_idx ON public.api_keys (company_id);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

-- An engineer manages their own keys. Deliberately not company-wide for
-- writes: a key is a credential for one person's assistant, and one worker
-- revoking another's would be surprising.
DROP POLICY IF EXISTS "own keys readable" ON public.api_keys;
CREATE POLICY "own keys readable" ON public.api_keys
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "own keys revocable" ON public.api_keys;
CREATE POLICY "own keys revocable" ON public.api_keys
  FOR UPDATE USING (user_id = auth.uid());

-- Creation goes through the edge function, which is the only place that can
-- generate a key and hash it without the raw value touching the client's
-- database layer. No INSERT policy: the service role bypasses RLS.

COMMENT ON TABLE public.api_keys IS
  'Long-lived credentials for the GasPilot API. Raw keys are never stored.';

-- ── Verification, for the API's own use ──
--
-- SECURITY DEFINER so the edge function can look up a hash without the service
-- role key having to be handed around, and so the lookup can also stamp
-- last_used_at in the same round trip.
CREATE OR REPLACE FUNCTION public.verify_api_key(p_key_hash text)
RETURNS TABLE (
  key_id uuid,
  company_id uuid,
  user_id uuid,
  scopes text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.api_keys
  SET last_used_at = now()
  WHERE key_hash = p_key_hash
    AND revoked_at IS NULL;

  RETURN QUERY
  SELECT k.id, k.company_id, k.user_id, k.scopes
  FROM public.api_keys k
  WHERE k.key_hash = p_key_hash
    AND k.revoked_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_api_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_api_key(text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.verify_api_key(text) TO service_role;
