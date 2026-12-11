// ─── Pure job/site-address helpers ──────────────────────────────────
// No external imports so this stays unit-testable under the tsx/node test
// runner (customerUtils.ts pulls in the supabase client, which can't load in
// a plain node context). customerUtils and CustomerSelector re-export these.

export interface JobAddressFormFields {
  sameAsBilling: boolean;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postCode: string;
  jobAddressLine1: string;
  jobAddressLine2: string;
  jobCity: string;
  jobPostCode: string;
}

/** The customer fields buildCustomerSnapshot reads. Structural so this module
 *  stays free of the supabase import that makes customerUtils untestable. */
export interface CustomerSnapshotFormFields extends JobAddressFormFields {
  customerName: string;
  customerCompany: string;
  region: string;
  phone: string;
  email: string;
  siteContactName: string;
  siteContactEmail: string;
}

/**
 * The customer record captured onto a document: the LANDLORD, i.e. whoever is
 * billed. The property being worked on is a separate thing and lives in
 * `documents.job_address` via buildJobAddressPayload.
 *
 * This used to set address_line_1/city/postal_code from the *site* address
 * whenever one differed from billing:
 *
 *     const activeAddressLine1 = form.sameAsBilling
 *       ? form.addressLine1
 *       : form.jobAddressLine1 || form.addressLine1;
 *
 * Two things went wrong as a result. The load path reads `address_line_1` back
 * into the billing field, so reopening the document showed the site address as
 * the landlord's — the reported "site address overwrites the landlord's". Worse,
 * buildCustomerInsert feeds this same snapshot into the `customers` table, so
 * saving one invoice with a distinct site address overwrote that customer's
 * real address everywhere in the app.
 *
 * The address fields are now always the billing address. Nothing is lost: the
 * site address is still stored on the document in job_address, and the
 * site_contact fields still only populate when a distinct site exists.
 */
export function buildCustomerSnapshot(form: CustomerSnapshotFormFields) {
  const combinedAddress = [
    form.addressLine1,
    form.addressLine2,
    form.city,
    form.region,
    // Upper-cased to match postal_code below. They disagreed, and this string
    // is the one the PDF prints and the email subject reads.
    form.postCode.trim().toUpperCase(),
  ]
    .filter(Boolean)
    .join(', ');

  return {
    name: form.customerName.trim() || form.customerCompany.trim(),
    company_name: form.customerCompany.trim(),
    address_line_1: form.addressLine1.trim(),
    address_line_2: form.addressLine2.trim(),
    city: form.city.trim(),
    region: form.region.trim(),
    postal_code: form.postCode.trim().toUpperCase(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    site_contact_name: form.sameAsBilling ? '' : form.siteContactName.trim(),
    site_contact_email: form.sameAsBilling ? '' : form.siteContactEmail.trim(),
    // Kept for the documents already written with a polluted address_line_1 —
    // resolveBillingAddressFields prefers these when restoring a form.
    billing_address_line_1: form.addressLine1.trim(),
    billing_address_line_2: form.addressLine2.trim(),
    billing_city: form.city.trim(),
    billing_postal_code: form.postCode.trim().toUpperCase(),
    address: combinedAddress || 'No address provided',
  };
}

/**
 * The billing fields to restore from a saved `customer_snapshot`.
 *
 * Prefers the `billing_*` keys. Documents written before the fix above have
 * the *site* address in `address_line_1` but the landlord's real address in
 * `billing_address_line_1`, so reading the billing keys first repairs those
 * rows on open rather than showing the wrong address again.
 */
export function resolveBillingAddressFields(snapshot: any) {
  const snap = snapshot || {};
  const pick = (billing: unknown, legacy: unknown) => {
    const b = typeof billing === 'string' ? billing.trim() : '';
    if (b) return b;
    return typeof legacy === 'string' ? legacy : '';
  };
  return {
    addressLine1: pick(snap.billing_address_line_1, snap.address_line_1) || '',
    addressLine2: pick(snap.billing_address_line_2, snap.address_line_2) || '',
    city: pick(snap.billing_city, snap.city) || '',
    postCode: pick(snap.billing_postal_code, snap.postal_code) || '',
  };
}

/** The address that should appear on the document (site address, or billing when "same as billing"). */
export function resolveActiveJobAddress(form: JobAddressFormFields) {
  if (form.sameAsBilling) {
    return {
      jobAddress1: form.addressLine1,
      jobAddress2: form.addressLine2,
      jobCity: form.city,
      jobPostcode: form.postCode,
    };
  }
  return {
    jobAddress1: form.jobAddressLine1,
    jobAddress2: form.jobAddressLine2,
    jobCity: form.jobCity,
    jobPostcode: form.jobPostCode,
  };
}

/**
 * Build the `documents.job_address` payload. Stores the resolved site address
 * (so downstream PDF/detail consumers still have a property address) AND an
 * explicit `same_as_billing` flag so we can faithfully restore the toggle on
 * reload — instead of guessing from whether line 1 happens to be populated.
 */
export function buildJobAddressPayload(form: JobAddressFormFields) {
  const addr = resolveActiveJobAddress(form);
  return {
    same_as_billing: form.sameAsBilling,
    address_line_1: addr.jobAddress1 || null,
    address_line_2: addr.jobAddress2 || null,
    city: addr.jobCity || null,
    postcode: addr.jobPostcode || null,
  };
}

/**
 * Restore the "same as billing" intent from a saved `documents.job_address`.
 * - New docs carry an explicit `same_as_billing` flag → trust it.
 * - Legacy docs don't. Fall back to a heuristic: treat it as "same as billing"
 *   when there is no site line 1, or when the stored site address matches the
 *   billing address on the customer snapshot (the pre-fix bug wrote the billing
 *   address into job_address even when the user never entered a distinct site).
 */
/**
 * The site-address form fields to hydrate when loading a saved invoice/quote.
 *
 * buildJobAddressPayload deliberately mirrors the *billing* address into
 * `job_address` when "same as billing" is ticked, so downstream PDF and detail
 * consumers always have a property address to print. That mirror must never be
 * loaded back into the editable site fields.
 *
 * It was, and the result was the reported bug: open an invoice saved as "same
 * as billing", untick the toggle to enter a real site address, and the
 * landlord's address was already sitting in the site fields — the app appeared
 * to copy one address onto the other. Blank fields are correct here: there is
 * no distinct site address on record, which is exactly what the flag says.
 */
export function resolveSiteAddressFields(jobAddr: any, snapshot: any) {
  const sameAsBilling = resolveSameAsBilling(jobAddr, snapshot);
  const site = sameAsBilling ? null : jobAddr;
  return {
    sameAsBilling,
    jobAddressLine1: site?.address_line_1 || '',
    jobAddressLine2: site?.address_line_2 || '',
    jobCity: site?.city || '',
    jobPostCode: site?.postcode || '',
  };
}

export function resolveSameAsBilling(jobAddr: any, snapshot: any): boolean {
  if (jobAddr && typeof jobAddr.same_as_billing === 'boolean') {
    return jobAddr.same_as_billing;
  }
  const siteLine1 = (jobAddr?.address_line_1 || '').trim().toLowerCase();
  if (!siteLine1) return true;
  const billingLine1 = (
    snapshot?.billing_address_line_1 ||
    snapshot?.address_line_1 ||
    ''
  )
    .trim()
    .toLowerCase();
  const billingPostcode = (
    snapshot?.billing_postal_code ||
    snapshot?.postal_code ||
    ''
  )
    .trim()
    .toLowerCase();
  const sitePostcode = (jobAddr?.postcode || '').trim().toLowerCase();
  if (billingLine1 && siteLine1 === billingLine1) {
    // Matching postcode (or no postcode recorded) → this was really "same as billing".
    return !sitePostcode || !billingPostcode || sitePostcode === billingPostcode;
  }
  return false;
}
