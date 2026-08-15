-- Fix customer subscription gating trigger: customers are company-owned and do
-- not have a user_id column, so owner resolution must not reference NEW.user_id.
CREATE OR REPLACE FUNCTION public.enforce_customer_subscription_limits()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tier           text;
  customer_count int;
  owner_id       uuid;
BEGIN
  owner_id := COALESCE(
    (
      SELECT id
      FROM public.profiles
      WHERE company_id = NEW.company_id
        AND role = 'admin'
      LIMIT 1
    ),
    (
      SELECT id
      FROM public.profiles
      WHERE company_id = NEW.company_id
      LIMIT 1
    )
  );

  IF owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  tier := public.company_subscription_tier(owner_id);

  IF tier = 'pro' THEN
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
