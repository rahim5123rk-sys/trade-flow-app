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
