import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDocumentTotals,
  resolveDocumentGrandTotal,
} from '../src/utils/documentTotals';

test('grand total includes VAT (the bug: the app dropped it)', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 1, unitPrice: 100, vatPercent: 20}],
    discountPercent: 0,
  });
  assert.equal(totals.subtotal, 100);
  assert.equal(totals.vat, 20);
  // The old create-screen arithmetic produced 100 here and saved it as `total`.
  assert.equal(totals.grandTotal, 120);
});

test('zero-rated items still total correctly', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 2, unitPrice: 50, vatPercent: 0}],
  });
  assert.equal(totals.vat, 0);
  assert.equal(totals.grandTotal, 100);
});

test('mixed VAT rates across line items', () => {
  const totals = computeDocumentTotals({
    items: [
      {quantity: 1, unitPrice: 100, vatPercent: 20},
      {quantity: 1, unitPrice: 100, vatPercent: 5},
    ],
  });
  assert.equal(totals.subtotal, 200);
  assert.equal(totals.vat, 25);
  assert.equal(totals.grandTotal, 225);
});

test('discount scales VAT pro-rata, matching the PDF', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 1, unitPrice: 100, vatPercent: 20}],
    discountPercent: 10,
  });
  assert.equal(totals.discountAmount, 10);
  // VAT follows the goods down: 20 * (90/100)
  assert.equal(totals.vat, 18);
  assert.equal(totals.grandTotal, 108);
});

test('a 100% discount zeroes the document without producing NaN', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 1, unitPrice: 100, vatPercent: 20}],
    discountPercent: 100,
  });
  assert.equal(totals.vat, 0);
  assert.equal(totals.grandTotal, 0);
});

test('an empty document is zero, not NaN', () => {
  const totals = computeDocumentTotals({items: [], discountPercent: 20});
  assert.equal(totals.subtotal, 0);
  assert.equal(totals.vat, 0);
  assert.equal(totals.grandTotal, 0);
});

test('null and absent items are tolerated', () => {
  assert.equal(computeDocumentTotals({items: null}).grandTotal, 0);
  assert.equal(computeDocumentTotals({items: undefined}).grandTotal, 0);
});

test('string numbers from the jsonb column are parsed', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: '2', unitPrice: '10.50', vatPercent: '20'}],
    discountPercent: '0',
  });
  assert.equal(totals.subtotal, 21);
  assert.equal(totals.vat, 4.2);
  assert.equal(totals.grandTotal, 25.2);
});

test('an unparseable VAT rate does not NaN the whole total', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 1, unitPrice: 100, vatPercent: 'not a number'}],
  });
  assert.equal(totals.vat, 0);
  assert.equal(totals.grandTotal, 100);
});

test('a missing field is treated as zero rather than dropping the line', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 3, unitPrice: 10, vatPercent: null}],
  });
  assert.equal(totals.grandTotal, 30);
});

test('totals are rounded to whole pence', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 3, unitPrice: 0.335, vatPercent: 20}],
  });
  // Float accumulation must not leak into a money figure.
  assert.equal(totals.grandTotal, 1.21);
  assert.equal(Number.isInteger(totals.grandTotal * 100), true);
});

test('partial payment affects balance due but never the document value', () => {
  const totals = computeDocumentTotals({
    items: [{quantity: 1, unitPrice: 100, vatPercent: 20}],
    partialPayment: 50,
  });
  assert.equal(totals.grandTotal, 120, 'the invoice is still for 120');
  assert.equal(totals.balanceDue, 70);
});

// ─── resolveDocumentGrandTotal: fixing history without a migration ───

test('a legacy row with a VAT-exclusive stored total reports its real value', () => {
  // How rows were written before the fix: items carry 20% VAT, total does not.
  const legacyRow = {
    items: [{quantity: 1, unitPrice: 100, vatPercent: 20}],
    discount_percent: 0,
    total: 100,
  };
  assert.equal(resolveDocumentGrandTotal(legacyRow), 120);
});

test('a row with no items falls back to the stored total rather than reading zero', () => {
  assert.equal(resolveDocumentGrandTotal({items: [], total: 250}), 250);
  assert.equal(resolveDocumentGrandTotal({items: null, total: '99.99'}), 99.99);
});

test('revenue sums the final amounts of all documents', () => {
  const rows = [
    {items: [{quantity: 1, unitPrice: 100, vatPercent: 20}], total: 100},
    {items: [{quantity: 1, unitPrice: 200, vatPercent: 0}], total: 200},
    {items: [], total: 50},
  ];
  const revenue = rows.reduce((sum, r) => sum + resolveDocumentGrandTotal(r), 0);
  // 120 + 200 + 50. Summing the stored column gave 350.
  assert.equal(revenue, 370);
});

test('a missing document is zero, not a throw', () => {
  assert.equal(resolveDocumentGrandTotal(null), 0);
  assert.equal(resolveDocumentGrandTotal(undefined), 0);
});
