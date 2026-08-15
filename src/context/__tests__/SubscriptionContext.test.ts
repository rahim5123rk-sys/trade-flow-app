import test from 'node:test';
import assert from 'node:assert/strict';
import {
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

test('Supabase Pro + expires_at in past → drops to Standard', () => {
  const next = resolveIsPro({
    rcHasPro: false,
    supabase: { tier: 'pro', expiresAt: new Date(Date.now() - 60_000).toISOString(), trialEndsAt: null },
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
