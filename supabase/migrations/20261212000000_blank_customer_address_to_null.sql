-- ============================================
-- Blank customer addresses become NULL
--
-- Why this is a data fix and not a schema change:
--
-- idx_customers_dedup_no_email is a partial unique index on
--   (company_id, lower(name), lower(address_line_1))
--   WHERE email IS NULL AND address_line_1 IS NOT NULL
--
-- An empty string is not NULL, so a customer saved with no address satisfied
-- the WHERE clause and took the key (company_id, name, ''). The first such row
-- saved; every later one with the same name collided. That is why a placeholder
-- name — "Homeowner", "Tenant", "The Occupier" — could be used exactly once per
-- company and then failed with a duplicate error.
--
-- Nothing is wrong with the index. The applications were writing '' where they
-- meant "not recorded", and buildCustomerInsert has been corrected to write
-- NULL. This brings the rows already stored into line.
--
-- Safe by construction: it only ever removes entries from a partial index, so
-- it cannot fail on existing data and cannot introduce a collision. Every
-- reader of these columns coerces with `?? ''` or `typeof === 'string'`, so a
-- null reads as blank exactly as an empty string did.
-- ============================================

UPDATE public.customers
SET address_line_1 = NULL
WHERE address_line_1 = '';

UPDATE public.customers
SET address_line_2 = NULL
WHERE address_line_2 = '';

UPDATE public.customers
SET city = NULL
WHERE city = '';

UPDATE public.customers
SET region = NULL
WHERE region = '';

UPDATE public.customers
SET postal_code = NULL
WHERE postal_code = '';

-- The other half of the same confusion: an empty email also sits inside
-- idx_customers_dedup, where it keys every address-less customer of a given
-- name to the same row. Both applications already write null here, so this
-- only affects anything written before that was true.
UPDATE public.customers
SET email = NULL
WHERE email = '';
