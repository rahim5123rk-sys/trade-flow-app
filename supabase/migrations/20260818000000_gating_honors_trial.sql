-- Make server-side subscription gating honor the in-app trial and admin override,
-- matching the app's Pro resolution (resolveIsPro in src/context/subscriptionRules.ts).
--
-- Bug: a trial user is Pro in the app (trial_ends_at > now()) but the DB row stays
-- subscription_tier = 'starter' (the app only writes 'pro' for real RevenueCat
-- purchases). The customer/document gating triggers checked ONLY tier = 'pro', so
-- trial users were blocked from creating customers and documents — and creating a
-- job that adds a new customer hit the customer trigger too ("Starter plan limit
-- reached"). This aligns the server with the app.
--
-- This change only ADDS ways to qualify for Pro access; it never tightens gating.

-- ─────────────────────────────────────────────────────────────
-- Effective Pro access for a user's company (admin row wins; falls back to self).
-- True when: paid tier not expired, OR active in-app trial, OR active admin override.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.company_has_pro_access(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH resolved AS (
    SELECT COALESCE(
      (
        SELECT admin_p.id
        FROM public.profiles user_p
        JOIN public.profiles admin_p
          ON admin_p.company_id = user_p.company_id
         AND admin_p.role = 'admin'
        WHERE user_p.id = p_user_id
        LIMIT 1
      ),
      p_user_id
    ) AS effective_id
  )
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p, resolved r
    WHERE p.id = r.effective_id
      AND (
        (p.subscription_tier = 'pro'
          AND (p.subscription_expires_at IS NULL OR p.subscription_expires_at > now()))
        OR (p.trial_ends_at IS NOT NULL AND p.trial_ends_at > now())
        OR (p.admin_override = true
            AND (p.admin_override_expires_at IS NULL OR p.admin_override_expires_at > now()))
      )
  );
$$;

-- ─────────────────────────────────────────────────────────────
-- Documents trigger — honor trial/override via company_has_pro_access
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.enforce_document_subscription_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  doc_kind      text;
  monthly_count int;
  period_start  timestamptz;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.company_has_pro_access(NEW.user_id) THEN
    RETURN NEW;
  END IF;

  BEGIN
    doc_kind := COALESCE(NULLIF((NEW.payment_info::jsonb) ->> 'kind', ''), NEW.type);
  EXCEPTION WHEN others THEN
    doc_kind := NEW.type;
  END;

  IF doc_kind IS DISTINCT FROM 'cp12' THEN
    RAISE EXCEPTION 'A Pro subscription is required to create documents of type "%"', doc_kind
      USING ERRCODE = '42501',
            HINT    = 'Upgrade to Pro in Settings > Subscription.';
  END IF;

  period_start := date_trunc('month', now());

  SELECT COUNT(*) INTO monthly_count
  FROM public.documents d
  WHERE d.user_id IN (
          SELECT id FROM public.profiles
          WHERE company_id = (SELECT company_id FROM public.profiles WHERE id = NEW.user_id)
        )
    AND d.created_at >= period_start
    AND COALESCE(NULLIF((d.payment_info::jsonb) ->> 'kind', ''), d.type) = 'cp12';

  IF monthly_count >= 10 THEN
    RAISE EXCEPTION 'Starter plan limit reached: 10 CP12 documents per month. Upgrade to Pro for unlimited.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────────────────────
-- Customers trigger — honor trial/override via company_has_pro_access
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.enforce_customer_subscription_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  customer_count int;
  owner_id       uuid;
BEGIN
  owner_id := COALESCE(
    (SELECT id FROM public.profiles WHERE company_id = NEW.company_id AND role = 'admin' LIMIT 1),
    (SELECT id FROM public.profiles WHERE company_id = NEW.company_id LIMIT 1)
  );

  IF owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF public.company_has_pro_access(owner_id) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO customer_count
  FROM public.customers
  WHERE company_id = NEW.company_id;

  IF customer_count >= 10 THEN
    RAISE EXCEPTION 'Starter plan limit reached: 10 customers. Upgrade to Pro for unlimited.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;
