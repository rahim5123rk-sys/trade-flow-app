// The operations the API exposes, independent of how a request arrived.
//
// Extracted from document-create, which was written first and inlined all of
// this. Two copies of "resolve a customer by name" would eventually disagree
// about what counts as ambiguous, and that is the one decision in here that
// must never be guessed: invoicing the wrong person is not recoverable.

// A type-only import, so the pure helpers below load under the test runner
// without fetching the client from esm.sh.
import type {SupabaseClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {computeDocumentTotals} from './documentTotals.ts';
import {parseScheduledDate, resolveWhen} from './datePhrase.ts';
import {
  buildSnapshot,
  CUSTOMER_COLUMNS,
  formatHumanDate,
  isProblem,
  jobReference,
  normaliseItems,
  num,
  text,
  type LineItemInput,
  type Problem,
} from './api-inputs.ts';

// Re-exported so callers import the API's whole vocabulary from one place,
// while the pure half stays in a module the test runner can load.
export {
  buildSnapshot,
  CUSTOMER_COLUMNS,
  formatHumanDate,
  isProblem,
  jobReference,
  normaliseItems,
  num,
  text,
};
export {parseScheduledDate, resolveWhen};
export type {LineItemInput, Problem};


// ─── Customers ──────────────────────────────────────────────────

/**
 * Find the customer a caller means.
 *
 * An assistant told "invoice Mrs Patel" has a name, not a UUID, so a name is
 * accepted — but a name matching more than one customer is refused with the
 * candidates listed rather than guessed. An exact match wins over several
 * partial ones, so "Patel" is not ambiguous merely because "Patel & Sons"
 * also exists.
 */
export async function resolveCustomer(
  db: SupabaseClient,
  companyId: string,
  input: {customer_id?: unknown; customer_name?: unknown},
): Promise<Record<string, any> | Problem> {
  const id = text(input.customer_id);
  const name = text(input.customer_name);

  if (!id && !name) {
    return {
      status: 400,
      error: 'A customer is required.',
      hint: 'Send customer_id, or customer_name to match one by name.',
    };
  }

  if (id) {
    const {data} = await db.from('customers').select(CUSTOMER_COLUMNS)
      .eq('company_id', companyId).eq('id', id).maybeSingle();
    if (!data) return {status: 404, error: `No customer with id ${id} on this account.`};
    return data;
  }

  const {data: matches} = await db.from('customers').select(CUSTOMER_COLUMNS)
    .eq('company_id', companyId)
    .or(`name.ilike.%${name}%,company_name.ilike.%${name}%`)
    .limit(10);

  const found = matches ?? [];
  if (found.length === 0) {
    return {
      status: 404,
      error: `No customer matching "${name}".`,
      hint: 'Check the spelling, or create the customer first with POST /customers.',
    };
  }

  const lower = name.toLowerCase();
  const exact = found.filter(c =>
    text(c.name).toLowerCase() === lower || text(c.company_name).toLowerCase() === lower);

  if (exact.length === 1) return exact[0];
  if (found.length === 1) return found[0];

  return {
    status: 409,
    error: `"${name}" matches ${found.length} customers, so nothing was created.`,
    hint: 'Send customer_id for the one you mean.',
    candidates: found.map(c => ({
      customer_id: c.id, name: c.name, company_name: c.company_name, city: c.city,
    })),
  };
}

// ─── Documents ──────────────────────────────────────────────────

/**
 * Build the document row, totals included.
 *
 * The caller cannot set a total: it is computed from the line items with the
 * same function the app and the PDF use, so the figure on the invoice can
 * never disagree with the lines on it.
 */
export function buildDocumentPayload(opts: {
  companyId: string;
  userId: string;
  type: 'invoice' | 'quote';
  reference: string;
  customer: Record<string, any>;
  items: ReturnType<typeof normaliseItems>;
  discountPercent: number;
  issueDate: string;
  dueDate: string | null;
  status: string;
  notes: string | null;
  paymentInfo: string | null;
}) {
  const totals = computeDocumentTotals({
    items: opts.items as any,
    discountPercent: opts.discountPercent,
  });

  return {
    payload: {
      company_id: opts.companyId,
      user_id: opts.userId,
      type: opts.type,
      number: parseInt(String(opts.reference).replace(/\D/g, ''), 10) || 1,
      reference: opts.reference,
      issue_date: opts.issueDate,
      expiry_date: opts.dueDate,
      status: opts.status,
      customer_id: opts.customer.id,
      customer_snapshot: buildSnapshot(opts.customer),
      job_id: null as string | null,
      job_address: {
        same_as_billing: true,
        address_line_1: opts.customer.address_line_1 ?? null,
        address_line_2: opts.customer.address_line_2 ?? null,
        city: opts.customer.city ?? null,
        postcode: opts.customer.postal_code ?? null,
      },
      items: opts.items,
      subtotal: totals.subtotal,
      discount_percent: opts.discountPercent,
      total: totals.grandTotal,
      notes: opts.notes,
      payment_info: opts.paymentInfo,
      sync_to_xero: false,
    },
    totals,
  };
}

/** The company's saved bank details, as the app defaults them. */
export async function defaultPaymentInfo(
  db: SupabaseClient,
  companyId: string,
): Promise<string | null> {
  const {data} = await db.from('companies').select('settings').eq('id', companyId).maybeSingle();
  return data?.settings?.invoiceNotes ?? null;
}

// ─── Jobs ───────────────────────────────────────────────────────

export async function reserveJobNumber(
  db: SupabaseClient,
  companyId: string,
): Promise<{reference: string; number: number}> {
  const {data: company} = await db
    .from('companies').select('settings').eq('id', companyId).maybeSingle();

  let number = Number(company?.settings?.nextJobNumber) || 1;

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const reference = jobReference(number);
    const {data: clash} = await db.from('jobs').select('id')
      .eq('company_id', companyId).eq('reference', reference).limit(1).maybeSingle();
    if (!clash) return {reference, number};
    number += 1;
  }
  return {reference: `JR-${Date.now().toString().slice(-6)}`, number};
}

/** Move the counter past the number a job took, never backwards. */
export async function advanceJobNumber(
  db: SupabaseClient,
  companyId: string,
  usedNumber: number,
): Promise<void> {
  const {data: company} = await db
    .from('companies').select('settings').eq('id', companyId).maybeSingle();
  const settings = company?.settings ?? {};
  const next = Math.max(Number(settings.nextJobNumber) || 1, usedNumber + 1);
  await db.from('companies')
    .update({settings: {...settings, nextJobNumber: next}})
    .eq('id', companyId);
}

/**
 * Parse a date an assistant might send.
 *
 * jobs.scheduled_date is epoch milliseconds, not a timestamp — writing an ISO
 * string there fails with "invalid input syntax for type bigint". Accepts a
 * number, an ISO string, or a plain date with an optional time.
 */
