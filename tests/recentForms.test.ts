import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recentFormTypes} from '../src/utils/recentForms';

/**
 * Which certificate gets a home-screen tile.
 *
 * The rule is "most recently issued", not "most issued": an engineer who
 * switches from servicing to installations for a fortnight should see
 * installations, where a running tally would keep insisting on services.
 */
const row = (type: string, created_at: string) => ({type, created_at});

test('the most recently issued form comes first', () => {
  const forms = recentFormTypes([
    row('service_record', '2026-12-01T09:00:00Z'),
    row('cp12', '2026-11-20T09:00:00Z'),
  ]);
  assert.equal(forms[0]?.type, 'service_record');
  assert.equal(forms[1]?.type, 'cp12');
});

test('order comes from the dates, not the array', () => {
  // The caller orders by created_at desc, but this must not depend on it.
  const forms = recentFormTypes([
    row('cp12', '2026-11-20T09:00:00Z'),
    row('service_record', '2026-12-01T09:00:00Z'),
  ]);
  assert.equal(forms[0]?.type, 'service_record');
});

test('a repeated type appears once, at its most recent date', () => {
  const forms = recentFormTypes([
    row('cp12', '2026-12-05T09:00:00Z'),
    row('service_record', '2026-12-03T09:00:00Z'),
    row('cp12', '2026-01-01T09:00:00Z'),
  ]);
  assert.deepEqual(forms.map(f => f.type), ['cp12', 'service_record']);
});

test('invoices and quotes are excluded', () => {
  // They have their own tiles; repeating them would push the certificates off
  // the end of the row.
  const forms = recentFormTypes([
    row('invoice', '2026-12-08T09:00:00Z'),
    row('quote', '2026-12-07T09:00:00Z'),
    row('cp12', '2026-12-01T09:00:00Z'),
  ]);
  assert.deepEqual(forms.map(f => f.type), ['cp12']);
});

test('the limit is respected and defaults to two', () => {
  const rows = [
    row('cp12', '2026-12-05T09:00:00Z'),
    row('service_record', '2026-12-04T09:00:00Z'),
    row('commissioning', '2026-12-03T09:00:00Z'),
  ];
  assert.equal(recentFormTypes(rows).length, 2);
  assert.equal(recentFormTypes(rows, 1).length, 1);
  assert.equal(recentFormTypes(rows, 0).length, 0);
  assert.equal(recentFormTypes(rows, 10).length, 3);
});

test('an unknown type is dropped rather than made into a dead tile', () => {
  const forms = recentFormTypes([
    row('something_retired', '2026-12-08T09:00:00Z'),
    row('cp12', '2026-12-01T09:00:00Z'),
  ]);
  assert.deepEqual(forms.map(f => f.type), ['cp12']);
});

test('the kind falls back to the locked payload when type is empty', () => {
  // Rows written before documents.type carried the kind.
  const forms = recentFormTypes([
    {type: '', payment_info: JSON.stringify({kind: 'service_record'}), created_at: '2026-12-08T09:00:00Z'},
  ]);
  assert.deepEqual(forms.map(f => f.type), ['service_record']);
});

test('payment_info that is not JSON is survivable', () => {
  // On invoices this column holds bank details as plain text.
  for (const payment_info of ['Sort code 00-00-00', '', '{broken', null]) {
    assert.doesNotThrow(() => recentFormTypes([
      {type: '', payment_info, created_at: '2026-12-08T09:00:00Z'},
    ]));
  }
});

test('no documents yields no tiles rather than throwing', () => {
  for (const input of [[], null, undefined]) {
    assert.deepEqual(recentFormTypes(input as never), []);
  }
});

test('a row with no date still counts, just last', () => {
  const forms = recentFormTypes([
    {type: 'cp12', created_at: null},
    row('service_record', '2026-12-01T09:00:00Z'),
  ]);
  assert.deepEqual(forms.map(f => f.type), ['service_record', 'cp12']);
});

test('every returned form has a usable route and icon', () => {
  // The tile renders straight from these, so an empty one is a dead button.
  const forms = recentFormTypes([
    row('cp12', '2026-12-05T09:00:00Z'),
    row('breakdown_report', '2026-12-04T09:00:00Z'),
  ]);
  assert.equal(forms.length, 2);
  for (const form of forms) {
    assert.ok(form.route.startsWith('/(app)/'), `bad route: ${form.route}`);
    assert.ok(form.icon.length > 0);
    assert.ok(form.shortLabel.length > 0);
    assert.equal(form.available, true);
  }
});

test('the dashboard asks for one recent form, not two', () => {
  // Six tiles put Invoice and Quote off the right edge of a 393pt phone: the
  // row is 80pt tiles with 14pt gaps inside 20pt padding, so four fit and
  // each extra one costs 94pt against 353pt of visible width.
  const dashboard = readFileSync(
    new URL('../app/(app)/(tabs)/dashboard.tsx', import.meta.url).pathname,
    'utf8',
  );
  assert.match(dashboard, /recentFormTypes\(data, 1\)/);
});

test('the recent tile replaces the Certificates hub rather than joining it', () => {
  const dashboard = readFileSync(
    new URL('../app/(app)/(tabs)/dashboard.tsx', import.meta.url).pathname,
    'utf8',
  );
  assert.match(dashboard, /recentForms\.length === 0 && \(/);
});
