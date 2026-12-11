import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSnapshot,
  jobReference,
  normaliseItems,
  num,
  parseScheduledDate,
  text,
} from '../supabase/functions/_shared/api-inputs';
import {hasProAccess, hashApiKey} from '../supabase/functions/_shared/api-credentials';

/**
 * The API's input handling.
 *
 * An assistant sends what a person said, which means loosely-shaped values
 * arrive: "£180" as a string, a date with no time, a quantity left out. The
 * rule is that anything ambiguous about money or identity is refused, and
 * anything merely untidy is tidied.
 */

// ─── Dates ──────────────────────────────────────────────────────

test('a plain date defaults to 9am local', () => {
  const when = parseScheduledDate('2026-12-18');
  const d = new Date(when!);
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 11);
  assert.equal(d.getDate(), 18);
  assert.equal(d.getHours(), 9);
  assert.equal(d.getMinutes(), 0);
});

test('a date and a separate time are combined in local time', () => {
  // Built from local parts on purpose: the engineer means 14:30 where they are
  // standing, not 14:30 UTC.
  const d = new Date(parseScheduledDate('2026-12-18', '14:30')!);
  assert.equal(d.getHours(), 14);
  assert.equal(d.getMinutes(), 30);
});

test('a single-digit hour is accepted', () => {
  const d = new Date(parseScheduledDate('2026-12-18', '9:15')!);
  assert.equal(d.getHours(), 9);
  assert.equal(d.getMinutes(), 15);
});

test('epoch milliseconds pass straight through', () => {
  // scheduled_date is a bigint column; an ISO string there fails the insert.
  assert.equal(parseScheduledDate(1797000000000), 1797000000000);
});

test('an ISO timestamp is accepted', () => {
  assert.equal(parseScheduledDate('2026-12-18T14:30:00.000Z'), Date.parse('2026-12-18T14:30:00.000Z'));
});

test('an unreadable date is null, not today', () => {
  // Silently booking a job for today would be worse than refusing.
  for (const value of ['', '   ', 'next Tuesday', 'soon', null, undefined, {}]) {
    assert.equal(parseScheduledDate(value as never), null, `${JSON.stringify(value)} should not parse`);
  }
});

test('a bad time falls back to 9am rather than rejecting the date', () => {
  const d = new Date(parseScheduledDate('2026-12-18', 'morning')!);
  assert.equal(d.getHours(), 9);
});

// ─── Numbers and line items ─────────────────────────────────────

test('money arrives as a string and is still a number', () => {
  assert.equal(num('180'), 180);
  assert.equal(num('180.50'), 180.5);
  assert.equal(num(180), 180);
});

test('an unparseable number uses the fallback, never NaN', () => {
  // NaN in a total would reach the database and the PDF.
  for (const value of ['', '   ', 'free', null, undefined, {}, NaN, Infinity]) {
    assert.equal(num(value as never, 0), 0, `${JSON.stringify(value)} should fall back`);
    assert.ok(!Number.isNaN(num(value as never, 0)));
  }
});

test('line items without a description are dropped', () => {
  const items = normaliseItems([
    {description: 'Boiler service', quantity: 1, unitPrice: 90},
    {description: '   ', unitPrice: 50},
    {quantity: 2},
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].description, 'Boiler service');
});

test('a missing quantity is one, not zero', () => {
  // Zero would make the line free, which is the wrong way to be wrong.
  const [item] = normaliseItems([{description: 'Service', unitPrice: '90'}]);
  assert.equal(item.quantity, 1);
  assert.equal(item.unitPrice, 90);
  assert.equal(item.vatPercent, 0);
});

test('items that are not an array yield none', () => {
  for (const value of [null, undefined, 'Boiler service', {description: 'x'}]) {
    assert.deepEqual(normaliseItems(value as never), []);
  }
});

// ─── Snapshots ──────────────────────────────────────────────────

test('the snapshot carries the billing mirrors', () => {
  // The app's load path prefers billing_*; omitting them is what restored a
  // site address as the landlord's.
  const snap = buildSnapshot({
    name: 'Mrs Patel', address_line_1: '8 Mill Lane', city: 'Leeds', postal_code: 'ls1 4ab',
  });
  assert.equal(snap.billing_address_line_1, '8 Mill Lane');
  assert.equal(snap.billing_city, 'Leeds');
  assert.equal(snap.billing_postal_code, 'LS1 4AB');
});

test('the postcode is upper-cased and the address joined', () => {
  const snap = buildSnapshot({
    name: 'Mrs Patel', address_line_1: '8 Mill Lane', address_line_2: 'Flat 3',
    city: 'Leeds', postal_code: 'ls1 4ab',
  });
  assert.equal(snap.postal_code, 'LS1 4AB');
  assert.equal(snap.address, '8 Mill Lane, Flat 3, Leeds, LS1 4AB');
});

test('a company with no contact name falls back to the company name', () => {
  const snap = buildSnapshot({name: '', company_name: 'Acme Lettings'});
  assert.equal(snap.name, 'Acme Lettings');
});

test('a customer with no address says so rather than being blank', () => {
  assert.equal(buildSnapshot({name: 'Mr Jones'}).address, 'No address provided');
});

// ─── References ─────────────────────────────────────────────────

test('job references match the app’s JR- format', () => {
  // Not the get_next_job_reference RPC, which emits JOB- off its own counter.
  assert.equal(jobReference(1), 'JR-0001');
  assert.equal(jobReference(42), 'JR-0042');
  assert.equal(jobReference(12345), 'JR-12345');
});

// ─── Credentials ────────────────────────────────────────────────

test('the key hash is stable and not the key', () => {
  // A leaked database must give an attacker nothing they can send.
  const key = 'gp_live_abc123';
  return Promise.all([hashApiKey(key), hashApiKey(key)]).then(([a, b]) => {
    assert.equal(a, b);
    assert.equal(a.length, 64);
    assert.ok(!a.includes('gp_live'));
  });
});

test('different keys hash differently', async () => {
  const a = await hashApiKey('gp_live_aaa');
  const b = await hashApiKey('gp_live_aab');
  assert.notEqual(a, b);
});

test('a live Pro subscription passes', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal(hasProAccess({subscription_tier: 'pro', subscription_expires_at: future}), true);
});

test('an expired Pro subscription does not', () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  assert.equal(hasProAccess({subscription_tier: 'pro', subscription_expires_at: past}), false);
});

test('a null expiry counts as live, because that is how a grant is stored', () => {
  assert.equal(hasProAccess({subscription_tier: 'pro', subscription_expires_at: null}), true);
});

test('an active trial passes without a paid tier', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal(hasProAccess({subscription_tier: 'starter', trial_ends_at: future}), true);
});

test('an expired trial on starter does not', () => {
  const past = new Date(Date.now() - 1000).toISOString();
  assert.equal(hasProAccess({subscription_tier: 'starter', trial_ends_at: past}), false);
});

test('no profile is not Pro', () => {
  // The API must refuse rather than default open when the lookup returns
  // nothing.
  assert.equal(hasProAccess(null), false);
  assert.equal(hasProAccess(undefined), false);
  assert.equal(hasProAccess({}), false);
});

test('text() trims and never returns a non-string', () => {
  assert.equal(text('  Mrs Patel '), 'Mrs Patel');
  for (const value of [null, undefined, 42, {}, []]) {
    assert.equal(text(value as never), '');
  }
});
