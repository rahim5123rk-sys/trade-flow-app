import test from 'node:test';
import assert from 'node:assert/strict';
import {sanitizeRecipients, splitRecipients} from '../src/utils/emailRecipients';

/**
 * The send-email modal asked for extra recipients every time it opened, and
 * forgot the ones already saved on the document. The cause was two lines in
 * sequence: the saved extras were concatenated into the defaults, and then the
 * extras list was reset to empty — so the addresses were technically included
 * in the send but the list that showed them was blank, and anyone looking at
 * it typed them in again.
 */

const landlord = 'Landlord@Example.com';
const tenant = 'tenant@example.com';
const customer = 'customer@example.com';

test('the document’s own addresses are the defaults', () => {
  const {defaults} = splitRecipients([landlord, tenant, customer], []);
  assert.deepEqual(defaults, ['landlord@example.com', tenant, customer]);
});

test('saved extras are returned as extras, not silently merged', () => {
  const {defaults, extras} = splitRecipients([customer], ['agent@example.com']);
  assert.deepEqual(defaults, [customer]);
  assert.deepEqual(extras, ['agent@example.com']);
});

test('an extra that is already a default is not listed twice', () => {
  // Listed twice it reads as a mistake, and removing one leaves the other.
  const {defaults, extras} = splitRecipients([customer], [customer, 'agent@example.com']);
  assert.deepEqual(defaults, [customer]);
  assert.deepEqual(extras, ['agent@example.com']);
});

test('duplicate detection ignores case and surrounding space', () => {
  const {extras} = splitRecipients([customer], ['  CUSTOMER@EXAMPLE.COM  ']);
  assert.deepEqual(extras, []);
});

test('invalid addresses are dropped from both lists', () => {
  const {defaults, extras} = splitRecipients(
    ['', '   ', 'not-an-email', customer],
    ['also bad', 'agent@example.com'],
  );
  assert.deepEqual(defaults, [customer]);
  assert.deepEqual(extras, ['agent@example.com']);
});

test('a document with no addresses at all yields two empty lists', () => {
  const {defaults, extras} = splitRecipients([''], []);
  assert.deepEqual(defaults, []);
  assert.deepEqual(extras, []);
  // The caller uses this to decide whether to refuse the send.
  assert.equal([...defaults, ...extras].length, 0);
});

test('nothing is lost: every valid address appears exactly once', () => {
  const own = [landlord, tenant, customer];
  const saved = [customer, 'agent@example.com', 'AGENT@example.com'];
  const {defaults, extras} = splitRecipients(own, saved);
  const all = [...defaults, ...extras];
  assert.equal(new Set(all).size, all.length, 'a recipient appears more than once');
  for (const email of [landlord, tenant, customer, 'agent@example.com']) {
    assert.ok(all.includes(email.toLowerCase()), `${email} was dropped`);
  }
});

test('order is stable: own addresses first, extras after', () => {
  const {defaults, extras} = splitRecipients([customer], ['agent@example.com']);
  assert.deepEqual([...defaults, ...extras], [customer, 'agent@example.com']);
});

test('sanitizeRecipients still behaves as its thirty callers expect', () => {
  // It moved modules; this is the contract they rely on.
  assert.deepEqual(sanitizeRecipients([' A@B.co ', 'a@b.co', 'x']), ['a@b.co']);
  assert.deepEqual(sanitizeRecipients([]), []);
});
