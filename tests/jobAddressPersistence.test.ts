import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobAddressPayload,
  resolveSameAsBilling,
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
