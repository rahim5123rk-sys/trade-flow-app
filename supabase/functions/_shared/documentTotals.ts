// ⚠ BYTE COPY of src/utils/documentTotals.ts — DO NOT EDIT.
//
// Edge functions are bundled from supabase/functions alone and cannot import
// from src/, so the invoice arithmetic has to live here too. A copy is only
// safe if drift is impossible to ship, so tests/documentTotalsParity.test.ts
// asserts this file is byte-identical to the original and fails the suite the
// moment they diverge. Change the original; re-copy this.

/**
 * The one place invoice and quote money is calculated.
 *
 * There used to be two implementations. The PDF (DocumentGenerator) added VAT
 * to the grand total; the create screens did `subtotal - discount` and left VAT
 * out entirely, then wrote *that* figure to `documents.total`. So the customer
 * received a VAT-inclusive invoice while the app stored — and reported revenue
 * from — the VAT-exclusive one. Every VAT-bearing invoice understated by its
 * whole VAT amount, and the documents-tab revenue drifted further from the
 * PDFs with each one raised.
 *
 * The PDF was the figure the customer actually paid, so the PDF's arithmetic is
 * the definition here and every caller now goes through it.
 */

export interface DocumentLineItemLike {
  quantity: number | string | null | undefined;
  unitPrice: number | string | null | undefined;
  vatPercent: number | string | null | undefined;
}

export interface DocumentTotals {
  /** Sum of line totals, before discount and before VAT. */
  subtotal: number;
  /** Cash value of the discount percentage. */
  discountAmount: number;
  /** VAT after the discount has been applied pro-rata. */
  vat: number;
  /** What the document is for: (subtotal - discount) + VAT. */
  grandTotal: number;
  /** Still outstanding after any partial payment. Never the document's value. */
  balanceDue: number;
}

export interface ComputeTotalsInput {
  items: DocumentLineItemLike[] | null | undefined;
  discountPercent?: number | string | null;
  partialPayment?: number | string | null;
}

/**
 * Line items arrive from a jsonb column, so a number can come back as a
 * string, null, or absent. Anything unparseable is zero — a missing VAT rate
 * must not turn the whole total into NaN and wipe a figure off an invoice.
 */
function num(value: number | string | null | undefined): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Round to whole pence. Accumulated float error must not reach a total. */
function money(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeDocumentTotals(input: ComputeTotalsInput): DocumentTotals {
  const items = Array.isArray(input.items) ? input.items : [];

  let subtotal = 0;
  let vatBeforeDiscount = 0;
  for (const item of items) {
    const lineExVat = num(item?.quantity) * num(item?.unitPrice);
    subtotal += lineExVat;
    vatBeforeDiscount += lineExVat * (num(item?.vatPercent) / 100);
  }

  const discountAmount = subtotal * (num(input.discountPercent) / 100);

  // A discount reduces the VAT due along with the goods, so scale VAT by the
  // proportion of the subtotal that survives it. Guarded because a zero
  // subtotal makes the ratio NaN.
  const retainedRatio = subtotal === 0 ? 0 : (subtotal - discountAmount) / subtotal;
  const vat = vatBeforeDiscount * retainedRatio;

  const grandTotal = (subtotal - discountAmount) + vat;
  const balanceDue = grandTotal - num(input.partialPayment);

  return {
    subtotal: money(subtotal),
    discountAmount: money(discountAmount),
    vat: money(vat),
    grandTotal: money(grandTotal),
    balanceDue: money(balanceDue),
  };
}

/**
 * A saved document's true value, for display and for revenue aggregation.
 *
 * Recomputed from the stored line items rather than read from
 * `documents.total`, because rows written before the VAT fix hold the
 * VAT-exclusive figure. Deriving it means historical invoices report correctly
 * without rewriting financial records — the line items were always right, only
 * the summed column was wrong.
 *
 * Falls back to the stored column when a row has no usable items (legacy rows,
 * or a gas form that never had any), so nothing reads as £0.
 */
export function resolveDocumentGrandTotal(doc: {
  items?: DocumentLineItemLike[] | null;
  discount_percent?: number | string | null;
  total?: number | string | null;
} | null | undefined): number {
  if (!doc) return 0;

  const items = Array.isArray(doc.items) ? doc.items : [];
  if (items.length === 0) return money(num(doc.total));

  return computeDocumentTotals({
    items,
    discountPercent: doc.discount_percent,
  }).grandTotal;
}
