import test from 'node:test';
import assert from 'node:assert/strict';
import { trialFunnel } from '../supabase/functions/_shared/admin-trial-funnel';

const NOW = new Date('2026-12-08T12:00:00Z');
const PAST = '2026-11-01T00:00:00Z';
const FUTURE = '2027-01-01T00:00:00Z';

test('a finished trial now paying is a conversion', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE},
  ], NOW);
  assert.equal(f.converted, 1);
  assert.equal(f.lapsed, 0);
  assert.equal(f.conversionRate, 100);
});

test('a finished trial not paying has lapsed', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'starter'},
  ], NOW);
  assert.equal(f.lapsed, 1);
  assert.equal(f.converted, 0);
  assert.equal(f.conversionRate, 0);
});

test('an unfinished trial is counted as undecided, not as a failure', () => {
  // The important one: including live trials in the denominator would report
  // a conversion rate of 0% for someone who started their trial yesterday.
  const f = trialFunnel([
    {trial_ends_at: FUTURE, subscription_tier: 'starter'},
  ], NOW);
  assert.equal(f.inTrial, 1);
  assert.equal(f.decided, 0);
  assert.equal(f.conversionRate, null, 'no decided outcomes means no rate');
});

test('an admin grant is not a conversion', () => {
  // They are on Pro because we put them there; counting it would flatter the
  // very number we are trying to measure.
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE,
     admin_override: true, admin_override_expires_at: FUTURE},
  ], NOW);
  assert.equal(f.granted, 1);
  assert.equal(f.converted, 0);
  assert.equal(f.lapsed, 1, 'a granted account did not convert on its own');
});

test('an EXPIRED admin grant no longer shields the outcome', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE,
     admin_override: true, admin_override_expires_at: PAST},
  ], NOW);
  assert.equal(f.granted, 0);
  assert.equal(f.converted, 1, 'paying on their own now');
});

test('a subscription that has itself expired counts as lapsed', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: PAST},
  ], NOW);
  assert.equal(f.lapsed, 1);
});

test('someone who never had a trial is outside the funnel', () => {
  const f = trialFunnel([
    {subscription_tier: 'pro', subscription_expires_at: FUTURE},
    {subscription_tier: 'starter'},
  ], NOW);
  assert.equal(f.decided, 0);
  assert.equal(f.inTrial, 0);
  assert.equal(f.conversionRate, null);
});

test('the rate is computed over decided outcomes only', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE},
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE},
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: FUTURE},
    {trial_ends_at: PAST, subscription_tier: 'starter'},
    {trial_ends_at: FUTURE, subscription_tier: 'starter'},
    {subscription_tier: 'starter'},
  ], NOW);
  assert.equal(f.converted, 3);
  assert.equal(f.lapsed, 1);
  assert.equal(f.inTrial, 1);
  assert.equal(f.decided, 4);
  assert.equal(f.conversionRate, 75, '3 of 4 decided, not 3 of 6');
});

test('a null expiry is open-ended, not expired', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: null},
  ], NOW);
  assert.equal(f.converted, 1);
});

test('an unparseable expiry is treated as a data problem, not a lapse', () => {
  const f = trialFunnel([
    {trial_ends_at: PAST, subscription_tier: 'pro', subscription_expires_at: 'rubbish'},
  ], NOW);
  assert.equal(f.converted, 1, 'do not report churn because a column is malformed');
});

test('no profiles yields zeros and no rate', () => {
  for (const input of [[], null, undefined]) {
    const f = trialFunnel(input as any, NOW);
    assert.equal(f.decided, 0);
    assert.equal(f.conversionRate, null);
  }
});
