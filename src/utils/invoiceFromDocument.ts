// Turn a completed certificate into the first line of an invoice.
//
// After an engineer finishes a gas form the next thing they do is bill for it,
// and until now that meant retyping the customer, the property and a
// description of work they had just finished describing in detail. Everything
// needed is already on the document.
//
// Two rules shape this:
//
//  * The landlord comes from the document row, through
//    resolveBillingAddressFields — the helper that already handles the historic
//    rows where the site address was written into the billing keys.
//
//  * The property comes from the locked payload, because for a gas form that is
//    the only place it exists. Gas forms do not write the row's job_address
//    column; only invoices and quotes do. Reading the row for both is what made
//    the first version fill the landlord's address in as the service address.
//
//  * The description comes from the payload, because that is where the work is.
//    A service record knows it serviced a Vaillant ecoTEC in the airing
//    cupboard on a particular date; the invoice should say so without the
//    engineer typing it again.
//
// The description is an HTML string: that is what the line item holds and what
// RichTextLineInput edits. Only tags its sanitiser allows are emitted —
// <b> and <br> — so a seeded line behaves exactly like a typed one.

import {parseAddress} from './parseAddress';

/** Human labels, matching DOCUMENT_LABELS on the detail screen. */
const FORM_LABELS: Record<string, string> = {
  cp12: 'Gas Safety Certificate',
  service_record: 'Service Record',
  commissioning: 'Commissioning Certificate',
  decommissioning: 'Decommissioning Certificate',
  warning_notice: 'Warning Notice',
  breakdown_report: 'Breakdown Report',
  installation_cert: 'Installation Certificate',
};

/**
 * What was done, in the past tense, per form type. This is the phrase that
 * makes the line read like a bill for work rather than a document title.
 */
const WORK_PHRASES: Record<string, string> = {
  cp12: 'Landlord gas safety inspection',
  service_record: 'Appliance service',
  commissioning: 'Appliance commissioning',
  decommissioning: 'Appliance decommissioning',
  warning_notice: 'Unsafe appliance attendance and warning notice',
  breakdown_report: 'Breakdown call-out and repair',
  installation_cert: 'Appliance installation',
};

/** The verb used with the date, so "Inspected 8 December" reads correctly. */
const DATE_VERBS: Record<string, string> = {
  cp12: 'Inspected',
  service_record: 'Serviced',
  commissioning: 'Commissioned',
  decommissioning: 'Decommissioned',
  warning_notice: 'Issued',
  breakdown_report: 'Attended',
  installation_cert: 'Installed',
};

/**
 * Date field per form type. Each generator named its own, so there is no single
 * key to read; the document's issue_date is the fallback.
 */
const DATE_KEYS: Record<string, string[]> = {
  cp12: ['inspectionDate'],
  service_record: ['serviceDate'],
  commissioning: ['commissioningDate'],
  decommissioning: ['decommissionDate'],
  warning_notice: ['issueDate'],
  breakdown_report: ['reportDate'],
  installation_cert: ['installationDate'],
};

export interface InvoiceLineSeed {
  description: string;
  quantity: number;
  unitPrice: number;
  vatPercent: number;
}

/**
 * The payload as stored. The form data is under `pdfData` — the field name in
 * BaseLockedPayload — which is worth stating plainly because the first version
 * of this module read `data` instead. That is a key no payload has, so it
 * silently resolved to nothing: every description came out with the work phrase
 * and the reference but no appliances and no form-specific date, and the tests
 * passed because they were written against the same wrong assumption.
 */
export interface LockedPayloadLike {
  kind?: string;
  pdfData?: unknown;
}

function payloadData(payload: LockedPayloadLike | null): Record<string, unknown> | null {
  const data = payload?.pdfData;
  if (!data || typeof data !== 'object') return null;
  return data as Record<string, unknown>;
}

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/** HTML-escapes, because an appliance model can contain & or a stray angle. */
function esc(value: unknown): string {
  return text(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function documentFormLabel(kind: string): string {
  return FORM_LABELS[kind] ?? 'Certificate';
}

/**
 * One line per appliance: what it is, what it is, and where.
 *
 * Every form type stores an `appliances` array — the single-appliance forms
 * just have one entry — and each entry carries type, make, model and location.
 * Any of them can be blank, so the parts are joined only when present rather
 * than producing "Boiler — ,  , ".
 */
export function describeAppliances(appliances: unknown): string[] {
  if (!Array.isArray(appliances)) return [];
  return appliances
    .map(entry => {
      if (!entry || typeof entry !== 'object') return '';
      const a = entry as Record<string, unknown>;
      const makeModel = [text(a.make), text(a.model)].filter(Boolean).join(' ');
      const head = [text(a.type) || 'Appliance', makeModel].filter(Boolean).join(' — ');
      const where = text(a.location);
      return where ? `${head} (${where})` : head;
    })
    .filter(Boolean);
}

/**
 * Work actually carried out, where the form records it.
 *
 * The repair-shaped forms — breakdown, warning notice, installation,
 * commissioning, decommissioning — have remedialActionTaken and defectsFound
 * fields that say what the engineer did. That is the most billable sentence on
 * the whole document, so it belongs on the invoice.
 */
export function describeWorkDone(appliances: unknown): string[] {
  if (!Array.isArray(appliances)) return [];
  const lines: string[] = [];
  for (const entry of appliances) {
    if (!entry || typeof entry !== 'object') continue;
    const a = entry as Record<string, unknown>;
    const done = text(a.remedialActionTaken);
    const defects = text(a.defectsFound);
    if (done) lines.push(`Work carried out: ${done}`);
    else if (defects) lines.push(`Defects found: ${defects}`);
  }
  return lines;
}

function resolveDate(kind: string, data: Record<string, unknown>, fallback: string): string {
  for (const key of DATE_KEYS[kind] ?? []) {
    const value = text(data[key]);
    if (value) return value;
  }
  return fallback;
}

/**
 * Build the invoice's opening line from a finished gas form.
 *
 * Returns a single seed line rather than one per appliance: the engineer is
 * billing for a visit, not per boiler, and a line each would need a price each.
 * Price is left at zero because only the engineer knows what they charge —
 * everything else on the line is already known.
 */
export function buildInvoiceLineFromDocument(
  doc: {reference?: string | null; issue_date?: string | null; type?: string | null} | null,
  payload: LockedPayloadLike | null,
): InvoiceLineSeed {
  const kind = text(payload?.kind) || text(doc?.type);
  const data = payloadData(payload) ?? {};

  const label = documentFormLabel(kind);
  const work = WORK_PHRASES[kind] ?? label;
  const reference = text(doc?.reference);
  const date = resolveDate(kind, data, text(doc?.issue_date));
  const verb = DATE_VERBS[kind] ?? 'Completed';

  const parts: string[] = [`<b>${esc(work)}</b>`];

  const appliances = describeAppliances(data.appliances);
  for (const line of appliances) parts.push(esc(line));

  for (const line of describeWorkDone(data.appliances)) parts.push(esc(line));

  // The certificate's own identity, last, so the customer can match the
  // invoice to the document they were sent.
  const trailer = [
    date ? `${verb} ${date}` : '',
    reference ? `${label} ${reference}` : label,
  ].filter(Boolean).join(' · ');
  if (trailer) parts.push(esc(trailer));

  return {
    description: parts.join('<br>'),
    quantity: 1,
    unitPrice: 0,
    vatPercent: 0,
  };
}

export interface PropertyFields {
  sameAsBilling: boolean;
  jobAddressLine1: string;
  jobAddressLine2: string;
  jobCity: string;
  jobPostCode: string;
}

/**
 * The property the work was done at, from the certificate's payload.
 *
 * This exists because gas forms do not write the document row's job_address
 * column — only invoices and quotes do. A finished service record therefore
 * has the landlord in customer_snapshot and nothing at all in job_address, so
 * resolveSiteAddressFields(undefined, snapshot) correctly reports "no site
 * address recorded" and the invoice screen then mirrors the billing address
 * into the property fields. The result was an invoice showing the landlord's
 * address as the service address, which is wrong whenever the landlord does
 * not live in the property — which is the normal case for a landlord
 * certificate.
 *
 * The property address is in the locked payload as `propertyAddress`, joined
 * with commas, which is also the only place the form flows keep it. Split with
 * the same parseAddress the PDF generators use, so the invoice shows the
 * property exactly as the certificate printed it.
 *
 * Returns null when the payload has no property address, leaving the caller to
 * fall back to the document row.
 */
export function resolvePropertyFieldsFromPayload(
  payload: LockedPayloadLike | null,
  billing: {addressLine1?: string; postCode?: string} | null,
): PropertyFields | null {
  const data = payloadData(payload);
  if (!data) return null;

  const joined = text(data.propertyAddress);
  if (!joined) return null;

  const parsed = parseAddress(joined);
  if (!parsed.line1) return null;

  // Whether the toggle should read "same as billing" is a question about the
  // data, not a default: a landlord who lives in the property should still get
  // the ticked toggle rather than the same address typed twice.
  const norm = (value: unknown) => text(value).toLowerCase().replace(/\s+/g, ' ');
  const sameAsBilling = !!billing
    && norm(parsed.line1) === norm(billing.addressLine1)
    && (!parsed.postcode || !billing.postCode
      || norm(parsed.postcode) === norm(billing.postCode));

  return {
    sameAsBilling,
    jobAddressLine1: sameAsBilling ? '' : parsed.line1,
    jobAddressLine2: sameAsBilling ? '' : parsed.line2,
    jobCity: sameAsBilling ? '' : parsed.city,
    jobPostCode: sameAsBilling ? '' : parsed.postcode,
  };
}
