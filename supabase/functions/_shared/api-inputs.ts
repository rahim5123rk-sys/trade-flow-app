// Input handling for the GasPilot API.
//
// Deliberately free of imports — no Supabase client, no URL imports, no .ts
// specifiers — because that is what makes it loadable by the test runner. The
// same reason admin-stats-buckets.ts and documentTotals.ts are shaped this
// way: the API accepts whatever an assistant decided to send, so these rules
// are the ones most worth asserting, and they cannot be asserted from a file
// that only Deno can load.

export const CUSTOMER_COLUMNS =
  'id, name, company_name, email, phone, address_line_1, address_line_2, city, region, postal_code, address';

export interface Problem {
  status: number;
  error: string;
  hint?: string;
  candidates?: unknown[];
}

export function isProblem(value: unknown): value is Problem {
  return !!value && typeof value === 'object' && typeof (value as Problem).status === 'number';
}

export function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** "1 August 2026", the format the app stores and the PDF prints. */
export function formatHumanDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
}


/**
 * The customer_snapshot the app writes.
 *
 * The billing mirrors matter: the app's load path prefers billing_* keys, and
 * omitting them is what caused site addresses to be restored as the
 * landlord's. Always built from the customer's own address, which is the
 * billing address.
 */
export function buildSnapshot(customer: Record<string, any>) {
  // The postcode is upper-cased here as well as in postal_code. They used to
  // disagree: the joined string is what the PDF prints and what the email
  // subject reads, so a customer typing "ls1 4ab" got it upper-cased in one
  // field and not the other on the same document.
  const combined = [
    customer.address_line_1, customer.address_line_2,
    customer.city, customer.region, text(customer.postal_code).toUpperCase(),
  ].filter(Boolean).join(', ');

  return {
    name: text(customer.name) || text(customer.company_name),
    company_name: text(customer.company_name),
    address_line_1: text(customer.address_line_1),
    address_line_2: text(customer.address_line_2),
    city: text(customer.city),
    region: text(customer.region),
    postal_code: text(customer.postal_code).toUpperCase(),
    phone: text(customer.phone),
    email: text(customer.email),
    site_contact_name: '',
    site_contact_email: '',
    billing_address_line_1: text(customer.address_line_1),
    billing_address_line_2: text(customer.address_line_2),
    billing_city: text(customer.city),
    billing_postal_code: text(customer.postal_code).toUpperCase(),
    address: combined || text(customer.address) || 'No address provided',
  };
}


export interface LineItemInput {
  description?: unknown;
  quantity?: unknown;
  unitPrice?: unknown;
  vatPercent?: unknown;
}

export function normaliseItems(raw: unknown): LineItemInput[] {
  const items = Array.isArray(raw) ? raw as LineItemInput[] : [];
  return items
    .filter(item => text(item?.description) !== '')
    .map(item => ({
      description: text(item.description),
      quantity: num(item.quantity, 1),
      unitPrice: num(item.unitPrice, 0),
      vatPercent: num(item.vatPercent, 0),
    }));
}


export function jobReference(number: number): string {
  return `JR-${String(number).padStart(4, '0')}`;
}

/**
 * Take the next free job number.
 *
 * Deliberately companies.settings.nextJobNumber with the JR- prefix, matching
 * the app and the portal, and not the get_next_job_reference RPC: that
 * migration shipped but nothing calls it, and it emits JOB-0001 off a separate
 * counter. Using it here would give one company two numbering series.
 *
 * Checking whether the reference already exists closes the read-modify-write
 * race and repairs a counter that has drifted behind the rows in the table.
 */

export function parseScheduledDate(value: unknown, time?: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;

  const raw = text(value);
  if (!raw) return null;

  // A plain yyyy-mm-dd, with the time either appended or passed separately.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const clock = /^(\d{1,2}):(\d{2})$/.exec(text(time)) ?? ['', '9', '00'];
    return new Date(
      Number(y), Number(m) - 1, Number(d),
      Number(clock[1]), Number(clock[2]), 0, 0,
    ).getTime();
  }

  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}
