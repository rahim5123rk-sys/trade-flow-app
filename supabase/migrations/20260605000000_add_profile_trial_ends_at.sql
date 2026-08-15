-- Adds an in-app 7-day Pro trial that runs alongside (and before) any Apple
-- IAP / RevenueCat subscription. New admin registrations set this to now() + 7d
-- so they can use Pro features immediately. The same column is used to grant
-- milestone "gift" extensions (e.g. +7 days after the 5th certificate).
--
-- Existing users get NULL (no retroactive trial) so we don't accidentally
-- upgrade or downgrade anyone.
--
-- isPro resolution lives in src/context/subscriptionRules.ts and treats
-- trial_ends_at > now() as Pro access.

alter table public.profiles
  add column if not exists trial_ends_at timestamptz;

comment on column public.profiles.trial_ends_at is
  'In-app Pro trial expiry. Pro features are granted while trial_ends_at > now(), independent of RevenueCat. Extended by milestone gifts.';
