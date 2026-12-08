import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobAddressPayload,
  resolveSameAsBilling,
  resolveSiteAddressFields,
} from '../components/customerAddress';

const billing = {
  sameAsBilling: true,
  addressLine1: '12 Landlord House',
  addressLine2: 'Suite 3',
  city: 'London',
  postCode: 'EC1A 1BB',
  jobAddressLine1: '',
  jobAddressLine2: '',
  jobCity: '',
  jobPostCode: '',
};

const distinctSite = {
  sameAsBilling: false,
  addressLine1: '12 Landlord House',
  addressLine2: 'Suite 3',
  city: 'London',
  postCode: 'EC1A 1BB',
  jobAddressLine1: '5 Tenant Street',
  jobAddressLine2: 'Flat B',
  jobCity: 'Manchester',
  jobPostCode: 'M1 2AB',
};

test('same-as-billing round-trips: reload stays same-as-billing (no landlord-address reversion)', () => {
  const payload = buildJobAddressPayload(billing);
  assert.equal(payload.same_as_billing, true);
  // The old bug: line 1 was non-empty (billing address) so reload flipped to false.
  const snapshot = {billing_address_line_1: '12 Landlord House', billing_postal_code: 'EC1A 1BB'};
  assert.equal(resolveSameAsBilling(payload, snapshot), true);
});

test('distinct site address is preserved on save and reload', () => {
  const payload = buildJobAddressPayload(distinctSite);
  assert.equal(payload.same_as_billing, false);
  assert.equal(payload.address_line_1, '5 Tenant Street');
  assert.equal(payload.postcode, 'M1 2AB');
  const snapshot = {billing_address_line_1: '12 Landlord House', billing_postal_code: 'EC1A 1BB'};
  assert.equal(resolveSameAsBilling(payload, snapshot), false);
});

test('legacy doc without flag: billing address in job_address → treated as same-as-billing', () => {
  // Pre-fix documents wrote the billing address into job_address with no flag.
  const legacy = {
    address_line_1: '12 Landlord House',
    address_line_2: 'Suite 3',
    city: 'London',
    postcode: 'EC1A 1BB',
  };
  const snapshot = {billing_address_line_1: '12 Landlord House', billing_postal_code: 'EC1A 1BB'};
  assert.equal(resolveSameAsBilling(legacy, snapshot), true);
});

test('legacy doc without flag: genuinely distinct address → treated as distinct', () => {
  const legacy = {
    address_line_1: '5 Tenant Street',
    city: 'Manchester',
    postcode: 'M1 2AB',
  };
  const snapshot = {billing_address_line_1: '12 Landlord House', billing_postal_code: 'EC1A 1BB'};
  assert.equal(resolveSameAsBilling(legacy, snapshot), false);
});

test('empty job_address → same-as-billing', () => {
  assert.equal(resolveSameAsBilling(null, {}), true);
  assert.equal(resolveSameAsBilling({address_line_1: ''}, {}), true);
});

// ─── Site fields must not inherit the billing mirror ───────────────
// buildJobAddressPayload stores the billing address in job_address when
// "same as billing" is ticked, so the PDF always has a property address.
// Loading that mirror back into the editable site fields is what made the
// app appear to copy the site address onto the landlord.

test('same-as-billing doc loads with EMPTY site fields, not the billing mirror', () => {
  const saved = buildJobAddressPayload(billing);
  // The mirror is present on purpose...
  assert.equal(saved.address_line_1, '12 Landlord House');

  const snapshot = {address_line_1: '12 Landlord House', postal_code: 'EC1A 1BB'};
  const fields = resolveSiteAddressFields(saved, snapshot);

  assert.equal(fields.sameAsBilling, true);
  // ...but it must not land in the site inputs, or unticking the toggle hands
  // the user the landlord's address as the site address.
  assert.equal(fields.jobAddressLine1, '');
  assert.equal(fields.jobAddressLine2, '');
  assert.equal(fields.jobCity, '');
  assert.equal(fields.jobPostCode, '');
});

test('a genuine distinct site address is still restored in full', () => {
  const saved = buildJobAddressPayload(distinctSite);
  const snapshot = {address_line_1: '12 Landlord House', postal_code: 'EC1A 1BB'};
  const fields = resolveSiteAddressFields(saved, snapshot);

  assert.equal(fields.sameAsBilling, false);
  assert.equal(fields.jobAddressLine1, '5 Tenant Street');
  assert.equal(fields.jobAddressLine2, 'Flat B');
  assert.equal(fields.jobCity, 'Manchester');
  assert.equal(fields.jobPostCode, 'M1 2AB');
});

test('a legacy doc whose job_address mirrors billing also loads empty site fields', () => {
  // Pre-flag rows: billing address copied into job_address, no same_as_billing.
  const legacy = {
    address_line_1: '12 Landlord House',
    address_line_2: 'Suite 3',
    city: 'London',
    postcode: 'EC1A 1BB',
  };
  const snapshot = {address_line_1: '12 Landlord House', postal_code: 'EC1A 1BB'};
  const fields = resolveSiteAddressFields(legacy, snapshot);

  assert.equal(fields.sameAsBilling, true);
  assert.equal(fields.jobAddressLine1, '');
});

test('a missing job_address is same-as-billing with empty site fields', () => {
  const fields = resolveSiteAddressFields(null, {address_line_1: '12 Landlord House'});
  assert.equal(fields.sameAsBilling, true);
  assert.equal(fields.jobAddressLine1, '');
});
