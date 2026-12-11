// The two credential rules worth testing, with no Supabase client in scope.
//
// Split out of api-auth.ts, which constructs a client at module scope and so
// cannot load under the test runner. These are the parts where being wrong is
// a security problem rather than a bug: the hash is what makes a leaked
// database useless, and the Pro test is what stops the API being a way around
// the paywall.

/** SHA-256 hex. Must match whatever hashed the key on the way in. */
export async function hashApiKey(key: string): Promise<string> {
  const bytes = new TextEncoder().encode(key);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface SubscriptionFields {
  subscription_tier?: string | null;
  subscription_expires_at?: string | null;
  trial_ends_at?: string | null;
}

/**
 * Mirrors resolveIsPro in the app: a paid tier that has not expired, or an
 * active trial. A null expiry means "no end date", which is how an admin grant
 * is stored — so it counts as live rather than as expired.
 */
export function hasProAccess(profile: SubscriptionFields | null | undefined): boolean {
  if (!profile) return false;
  const now = Date.now();
  const live = (value?: string | null) => !value || new Date(value).getTime() > now;

  if (profile.subscription_tier === 'pro' && live(profile.subscription_expires_at)) return true;
  if (profile.trial_ends_at && new Date(profile.trial_ends_at).getTime() > now) return true;
  return false;
}
