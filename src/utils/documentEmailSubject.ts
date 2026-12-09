/**
 * Subject lines for document emails.
 *
 * Gas forms used to go out as "REF-0003 - Mr Landlord". A landlord with ten
 * properties has no way to tell which one that is, and the reference means
 * nothing to the recipient. The property address is the one detail that
 * identifies the job to the person reading it, so it leads.
 *
 * CP12 already did this ("Landlord Gas Safety Record for 12 Road Lane"); the
 * other six form types did not. This is that behaviour, shared.
 */

export interface SiteAddressSource {
  job_address?: {
    address_line_1?: string | null;
    city?: string | null;
    postcode?: string | null;
  } | null;
  customer_snapshot?: {
    address_line_1?: string | null;
    city?: string | null;
    postal_code?: string | null;
    address?: string | null;
  } | null;
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** "Flat 2" or "Unit 5" alone identifies nothing — qualify it with the town. */
function qualify(line1: string, city: string): string {
  const needsCity = line1.length <= 8 || /^(flat|unit|apt|apartment)\b/i.test(line1);
  return needsCity && city ? `${line1}, ${city}` : line1;
}

/**
 * A short, recognisable label for the property a document relates to.
 *
 * Prefers `job_address` — the property worked on. When "same as billing" was
 * ticked that column mirrors the billing address, which is still the right
 * property. Falls back to the customer snapshot for older rows.
 *
 * Deliberately short: the first address line is what people recognise, and a
 * full address makes the subject unreadable in a mail list. The city is added
 * only when line 1 is too terse to stand alone.
 */
export function resolveSiteAddressLabel(doc: SiteAddressSource | null | undefined): string {
  const job = doc?.job_address;
  const snap = doc?.customer_snapshot;

  const line1 = clean(job?.address_line_1) || clean(snap?.address_line_1);
  if (line1) {
    const city = clean(job?.city) || clean(snap?.city);
    return qualify(line1, city);
  }

  const postcode = clean(job?.postcode) || clean(snap?.postal_code);
  if (postcode) return postcode;

  // Last resort: the pre-combined address string, first segment only.
  const combined = clean(snap?.address);
  if (combined && combined.toLowerCase() !== 'no address provided') {
    return combined.split(',')[0].trim();
  }

  return '';
}

export interface EmailSubjectInput {
  /** "Service Record", "Invoice", "Landlord Gas Safety Record". */
  formLabel: string;
  /** "REF-0003", "INV-0012". */
  reference?: string | null;
  /** Property label from resolveSiteAddressLabel. */
  siteAddress?: string | null;
  /** Used only when there is no usable address. */
  customerName?: string | null;
  /**
   * Invoices and quotes keep their reference in the subject — the recipient
   * needs it to pay or to quote back. Gas forms lead with the property alone;
   * the reference is on the certificate itself.
   */
  includeReference?: boolean;
}

export function buildDocumentEmailSubject({
  formLabel,
  reference,
  siteAddress,
  customerName,
  includeReference = false,
}: EmailSubjectInput): string {
  const label = clean(formLabel) || 'Document';
  const ref = clean(reference);
  const site = clean(siteAddress);
  const customer = clean(customerName);

  const head = includeReference && ref ? `${label} ${ref}` : label;

  if (site) return `${head} for ${site}`;
  // No address on record: the customer name is better than a bare reference.
  if (customer) return `${head} for ${customer}`;
  return ref && !includeReference ? `${head} ${ref}` : head;
}

/**
 * Shorten a comma-joined address to the label a subject line wants.
 *
 * The gas forms store the property as one joined string, and a full address
 * makes a subject unreadable in a mail list — the first line is what people
 * recognise.
 */
export function shortenAddressLabel(joined: string | null | undefined): string {
  const parts = clean(joined).split(',').map(part => part.trim()).filter(Boolean);
  const line1 = parts[0] ?? '';
  if (!line1) return '';
  // The town is the second-to-last part when a postcode trails, which is how
  // every form joins it.
  const city = parts.length >= 3 ? parts[parts.length - 2] : (parts[1] ?? '');
  return qualify(line1, city);
}

/**
 * The property label for a gas form, taken from its locked payload.
 *
 * Gas forms never write the document row's job_address column — only invoices
 * and quotes do — so resolveSiteAddressLabel falls through to
 * customer_snapshot, which holds the landlord. The subject then named the
 * landlord's address as the place the work happened, which is wrong for every
 * landlord who does not live in the property they let.
 *
 * CP12 was right only because the detail screen special-cased
 * cp12Payload.pdfData.propertyAddress. Every form type has that field, so the
 * special case becomes the rule and the other six are fixed with it.
 *
 * The payload stores the address joined with commas, so it is split and
 * shortened to the same shape resolveSiteAddressLabel returns — a full address
 * makes the subject unreadable in a mail list. That also shortens CP12's
 * subject, which previously carried the whole thing.
 */
export function resolveDocumentPropertyLabel(
  payload: {pdfData?: unknown} | null | undefined,
  doc: SiteAddressSource | null | undefined,
): string {
  const pdfData = payload?.pdfData;
  const joined = pdfData && typeof pdfData === 'object'
    ? clean((pdfData as {propertyAddress?: unknown}).propertyAddress)
    : '';

  const fromPayload = shortenAddressLabel(joined);
  if (fromPayload) return fromPayload;

  return resolveSiteAddressLabel(doc);
}
