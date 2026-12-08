import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * The edge function needs the invoice arithmetic, and edge functions are
 * bundled from supabase/functions alone — they cannot import from src/. So the
 * module exists twice.
 *
 * A copy is only acceptable if drift cannot ship. This test is that guarantee:
 * it compares the two files after stripping the copy's header, so editing one
 * without re-copying fails the suite rather than quietly producing an endpoint
 * that totals invoices differently from the app.
 */
test('the edge-function copy of documentTotals matches the original exactly', () => {
  const original = readFileSync('src/utils/documentTotals.ts', 'utf8');
  const copy = readFileSync('supabase/functions/_shared/documentTotals.ts', 'utf8');

  // The copy carries a header explaining why it exists; everything after it
  // must be identical.
  const marker = '/**\n * The one place invoice and quote money is calculated.';
  const idx = copy.indexOf(marker);
  assert.ok(idx >= 0, 'copy should still contain the original module');

  assert.equal(
    copy.slice(idx),
    original.slice(original.indexOf(marker)),
    'supabase/functions/_shared/documentTotals.ts has drifted from '
    + 'src/utils/documentTotals.ts — re-copy it',
  );
});
