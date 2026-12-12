// ─── Customer Types & Pure Helpers ──────────────────────────────────
// Extracted from CustomerSelector.tsx to allow sharing across files
// without circular dependencies.

import { supabase } from '../src/config/supabase';
import { buildCustomerSnapshot as buildSnapshot } from './customerAddress';

export interface CustomerFormData {
  customerId: string | null;
  customerName: string;
  customerCompany: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postCode: string;
  phone: string;
  email: string;
  sameAsBilling: boolean;
  jobAddressLine1: string;
  jobAddressLine2: string;
  jobCity: string;
  jobPostCode: string;
  siteContactName: string;
  siteContactEmail: string;
  siteContactPhone: string;
  siteContactTitle: string;
}

export const EMPTY_CUSTOMER_FORM: CustomerFormData = {
  customerId: null,
  customerName: '',
  customerCompany: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  region: '',
  postCode: '',
  phone: '',
  email: '',
  sameAsBilling: true,
  jobAddressLine1: '',
  jobAddressLine2: '',
  jobCity: '',
  jobPostCode: '',
  siteContactName: '',
  siteContactEmail: '',
  siteContactPhone: '',
  siteContactTitle: '',
};


export function buildCustomerInsert(form: CustomerFormData, companyId: string) {
  const snapshot = buildSnapshot(form);
  return {
    company_id: companyId,
    name: snapshot.name,
    company_name: snapshot.company_name || null,
    // Null rather than '' when blank, and not merely for tidiness.
    //
    // idx_customers_dedup_no_email is a partial unique index on
    // (company_id, lower(name), lower(address_line_1)) WHERE email IS NULL AND
    // address_line_1 IS NOT NULL. An empty string is not null, so a customer
    // saved with no address took the key (company, name, '') and the index
    // applied — which meant a placeholder name like "Homeowner" could be used
    // exactly once, and every one after it failed to save. Storing null puts
    // those rows outside the index, where they belong: a customer with no
    // address and no email is not something the database can call a duplicate.
    address_line_1: snapshot.address_line_1 || null,
    address_line_2: snapshot.address_line_2 || null,
    city: snapshot.city || null,
    region: snapshot.region || null,
    postal_code: snapshot.postal_code || null,
    address: snapshot.address,
    phone: snapshot.phone || null,
    email: snapshot.email || null,
  };
}

export function getJobAddress(form: CustomerFormData) {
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

// Job-address persistence helpers live in the dependency-free customerAddress
// module (so they stay unit-testable); re-exported here as part of the customer
// API surface.
export {
  buildCustomerSnapshot,
  buildJobAddressPayload,
  resolveBillingAddressFields,
  resolveSameAsBilling,
  resolveSiteAddressFields,
} from './customerAddress';

export function prefillFromJob(job: any): CustomerFormData {
  const snap = job.customer_snapshot || {};
  return {
    customerId: job.customer_id || null,
    customerName: snap.name || '',
    customerCompany: snap.company_name || '',
    addressLine1: snap.address_line_1 || '',
    addressLine2: snap.address_line_2 || '',
    city: snap.city || '',
    region: snap.region || '',
    postCode: snap.postal_code || '',
    phone: snap.phone || '',
    email: snap.email || '',
    sameAsBilling: true,
    jobAddressLine1: snap.address_line_1 || '',
    jobAddressLine2: snap.address_line_2 || '',
    jobCity: snap.city || '',
    jobPostCode: snap.postal_code || '',
    siteContactName: snap.site_contact_name || '',
    siteContactEmail: snap.site_contact_email || '',
    siteContactPhone: '',
    siteContactTitle: '',
  };
}

export async function updateExistingCustomer(
  customerId: string,
  form: CustomerFormData,
) {
  const snapshot = buildSnapshot(form);
  const { error } = await supabase
    .from('customers')
    .update({
      name: snapshot.name,
      company_name: snapshot.company_name || null,
      address_line_1: snapshot.address_line_1,
      address_line_2: snapshot.address_line_2 || null,
      city: snapshot.city || null,
      region: snapshot.region || null,
      postal_code: snapshot.postal_code,
      address: snapshot.address,
      phone: snapshot.phone || null,
      email: snapshot.email || null,
    })
    .eq('id', customerId);
  if (error) throw error;
}
