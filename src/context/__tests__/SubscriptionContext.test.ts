import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RENEWAL_GRACE_MS,
  resolveIsPro,
  supabaseSaysProAndNotExpired,
  trialActive,
  trialDaysLeft,
} from '../subscriptionRules';

test('Supabase Pro + RC empty → stays Pro', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'pro', expiresAt: new Date(Date.now() + 86_400_000).toISOString(), trialEndsAt: null },
    previousIsPro: true,
  });
  assert.equal(next, true);
});

test('Supabase Pro + RC Pro → stays Pro', () => {
  const next = resolveIsPro({
    rcHasPro: true,
    supabase: { tier: 'pro', expiresAt: null, trialEndsAt: null },
    previousIsPro: true,
  });
  assert.equal(next, true);
});

test('Supabase Standard + RC Pro → flips to Pro', () => {
  const next = resolveIsPro({
    rcHasPro: true,
    supabase: { tier: 'starter', expiresAt: null, trialEndsAt: null },
    previousIsPro: false,
  });
  assert.equal(next, true);
});

// Expiry must be past the renewal grace window to count as lapsed — a few
// minutes over is an in-flight renewal, not a cancellation. See RENEWAL_GRACE_MS.
test('Supabase Pro + expires_at well past → drops to Standard', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: {
      tier: 'pro',
      expiresAt: new Date(Date.now() - RENEWAL_GRACE_MS - 60_000).toISOString(),
      trialEndsAt: null,
    },
    previousIsPro: true,
  });
  assert.equal(next, false);
});

test('Supabase Standard + RC empty → stays Standard', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'starter', expiresAt: null, trialEndsAt: null },
    previousIsPro: false,
  });
  assert.equal(next, false);
});

test('Listener fires later with empty entitlements → stays Pro (closure freshness)', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'pro', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), trialEndsAt: null },
    previousIsPro: true,
  });
  assert.equal(next, true);
});

test('supabaseSaysProAndNotExpired: null expiresAt is treated as never-expiring', () => {
  assert.equal(
    supabaseSaysProAndNotExpired({ tier: 'pro', expiresAt: null, trialEndsAt: null }),
    true,
  );
});

test('Trial active → resolves to Pro even with Starter tier and no RC', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() + 6 * 86_400_000).toISOString() },
    previousIsPro: false,
  });
  assert.equal(next, true);
});

test('Trial expired (past) → drops to Starter when no other Pro signal', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() - 60_000).toISOString() },
    previousIsPro: true,
  });
  assert.equal(next, false);
});

test('trialActive: future trial_ends_at → true; past or null → false', () => {
  assert.equal(trialActive({ tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() + 1000).toISOString() }), true);
  assert.equal(trialActive({ tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() - 1000).toISOString() }), false);
  assert.equal(trialActive({ tier: 'starter', expiresAt: null, trialEndsAt: null }), false);
});

test('trialDaysLeft: rounds up, 0 when expired/null', () => {
  assert.equal(trialDaysLeft({ tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() + 6.5 * 86_400_000).toISOString() }), 7);
  assert.equal(trialDaysLeft({ tier: 'starter', expiresAt: null, trialEndsAt: new Date(Date.now() - 1000).toISOString() }), 0);
  assert.equal(trialDaysLeft({ tier: 'starter', expiresAt: null, trialEndsAt: null }), 0);
});

// ─── Renewal grace ──────────────────────────────────────────
// subscription_expires_at falls due every month on a healthy subscription, so a
// late RENEWAL webhook must not read as a cancellation.

test('Pro with expiry just past → stays Pro during the renewal grace', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: {
      tier: 'pro',
      expiresAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(), // 1h ago
      trialEndsAt: null,
    },
    previousIsPro: true,
  });
  assert.equal(next, true);
});

test('Pro with expiry beyond the grace window → drops to Standard', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: {
      tier: 'pro',
      expiresAt: new Date(Date.now() - RENEWAL_GRACE_MS - 60_000).toISOString(),
      trialEndsAt: null,
    },
    previousIsPro: true,
  });
  assert.equal(next, false);
});

test('webhook-confirmed Starter revokes immediately, grace does not apply', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: {tier: 'starter', expiresAt: null, trialEndsAt: null},
    previousIsPro: true,
  });
  assert.equal(next, false);
});

test('unparseable expiry trusts the tier rather than revoking', () => {
  assert.equal(
    supabaseSaysProAndNotExpired({tier: 'pro', expiresAt: 'not-a-date', trialEndsAt: null}),
    true,
  );
});
