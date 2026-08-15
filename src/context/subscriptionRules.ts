// Pure helpers for the subscription-tier rule applied in SubscriptionContext.
// Extracted so they can be unit-tested without rendering a React tree or
// initialising the RevenueCat SDK.

export type SupabaseProState = {
  tier: 'pro' | 'starter' | null;
  expiresAt: string | null;
  /** In-app 7-day trial (and milestone-gift extensions). Independent of RC. */
  trialEndsAt: string | null;
};

export function supabaseSaysProAndNotExpired(state: SupabaseProState): boolean {
  if (state.tier !== 'pro') return false;
  if (!state.expiresAt) return true;
  return new Date(state.expiresAt).getTime() > Date.now();
}

/** True while the in-app trial (or extended gift period) is still active. */
export function trialActive(state: SupabaseProState): boolean {
  if (!state.trialEndsAt) return false;
  return new Date(state.trialEndsAt).getTime() > Date.now();
}

/** Days remaining on the in-app trial, rounded up. 0 if no trial / expired. */
export function trialDaysLeft(state: SupabaseProState): number {
  if (!state.trialEndsAt) return 0;
  const ms = new Date(state.trialEndsAt).getTime() - Date.now();
  if (ms <= 0) return 0;
  return Math.ceil(ms / (24 * 60 * 60 * 1000));
}

// RC may upgrade Standard → Pro, but may never downgrade Pro → Standard.
// Downgrades happen only via webhook (subscription_tier flipped server-side),
// genuine expiration (subscription_expires_at in the past), or trial expiry.
export function resolveIsPro(input: {
  rcHasPro: boolean;
  supabase: SupabaseProState;
  previousIsPro: boolean;
}): boolean {
  if (input.rcHasPro) return true;
  if (supabaseSaysProAndNotExpired(input.supabase)) return true;
  if (trialActive(input.supabase)) return true;
  return false;
}
