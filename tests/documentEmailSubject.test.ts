import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentEmailSubject,
  resolveDocumentPropertyLabel,
  resolveSiteAddressLabel,
  shortenAddressLabel,
} from '../src/utils/documentEmailSubject';

// ─── Which address identifies the job ──────────────────────────────

test('prefers the site address from job_address', () => {
  const doc = {
    job_address: {address_line_1: '12 Road Lane', city: 'Manchester'},
    customer_snapshot: {address_line_1: '1 Landlord Way', city: 'London'},
  };
  assert.equal(resolveSiteAddressLabel(doc), '12 Road Lane');
});

test('falls back to the customer snapshot when job_address is empty', () => {
  const doc = {job_address: null, customer_snapshot: {address_line_1: '1 Landlord Way'}};
  assert.equal(resolveSiteAddressLabel(doc), '1 Landlord Way');
});

test('qualifies a flat or unit number with the city', () => {
  // "Flat 2" on its own identifies nothing.
  assert.equal(
    resolveSiteAddressLabel({job_address: {address_line_1: 'Flat 2', city: 'Leeds'}}),
    'Flat 2, Leeds',
  );
  assert.equal(
    resolveSiteAddressLabel({job_address: {address_line_1: 'Unit 5', city: 'Hull'}}),
    'Unit 5, Hull',
  );
});

test('a full street address is left alone', () => {
  assert.equal(
    resolveSiteAddressLabel({job_address: {address_line_1: '12 Bakery Road', city: 'Leeds'}}),
    '12 Bakery Road',
  );
});

test('uses the postcode when there is no street line', () => {
  assert.equal(
    resolveSiteAddressLabel({job_address: {address_line_1: '', postcode: 'M1 2AB'}}),
    'M1 2AB',
  );
});

test('falls back to the first segment of a combined address', () => {
  assert.equal(
    resolveSiteAddressLabel({customer_snapshot: {address: '9 Old Road, Leeds, LS1 1AA'}}),
    '9 Old Road',
  );
});

test('the "No address provided" placeholder is not used as an address', () => {
  assert.equal(
    resolveSiteAddressLabel({customer_snapshot: {address: 'No address provided'}}),
    '',
  );
});

test('a missing document yields no address rather than throwing', () => {
  assert.equal(resolveSiteAddressLabel(null), '');
  assert.equal(resolveSiteAddressLabel(undefined), '');
  assert.equal(resolveSiteAddressLabel({}), '');
});

// ─── The subject line ──────────────────────────────────────────────

test('a gas form leads with the property, not the reference or client', () => {
  // The reported bug: this used to read "REF-0003 - Mr Landlord".
  const subject = buildDocumentEmailSubject({
    formLabel: 'Service Record',
    reference: 'REF-0003',
    siteAddress: '12 Road Lane',
    customerName: 'Mr Landlord',
  });
  assert.equal(subject, 'Service Record for 12 Road Lane');
});

test('an invoice keeps its reference, which the payer needs', () => {
  const subject = buildDocumentEmailSubject({
    formLabel: 'Invoice',
    reference: 'INV-0012',
    siteAddress: '12 Road Lane',
    customerName: 'Mr Landlord',
    includeReference: true,
  });
  assert.equal(subject, 'Invoice INV-0012 for 12 Road Lane');
});

test('with no address on record it names the customer instead', () => {
  const subject = buildDocumentEmailSubject({
    formLabel: 'Service Record',
    reference: 'REF-0003',
    siteAddress: '',
    customerName: 'Mr Landlord',
  });
  assert.equal(subject, 'Service Record for Mr Landlord');
});

test('with neither address nor customer it still reads sensibly', () => {
  assert.equal(
    buildDocumentEmailSubject({formLabel: 'Service Record', reference: 'REF-0003'}),
    'Service Record REF-0003',
  );
  assert.equal(
    buildDocumentEmailSubject({formLabel: 'Invoice', reference: 'INV-1', includeReference: true}),
    'Invoice INV-1',
  );
});

test('a blank label never produces an empty subject', () => {
  assert.equal(
    buildDocumentEmailSubject({formLabel: '  ', siteAddress: '12 Road Lane'}),
    'Document for 12 Road Lane',
  );
});

test('whitespace in inputs is trimmed rather than rendered', () => {
  assert.equal(
    buildDocumentEmailSubject({formLabel: 'Service Record', siteAddress: '  12 Road Lane  '}),
    'Service Record for 12 Road Lane',
  );
});

// ─── The property, not the landlord ─────────────────────────────
//
// Reported on service records: the subject named the landlord's address as the
// place the work happened. Gas forms never write the document row's
// job_address column — only invoices and quotes do — so resolveSiteAddressLabel
// fell through to customer_snapshot, which holds the landlord. CP12 looked
// right only because the detail screen special-cased its payload, so six of
// the seven form types were wrong.

test('the payload’s property beats the landlord in the snapshot', () => {
  const label = resolveDocumentPropertyLabel(
    {pdfData: {propertyAddress: '8 Mill Lane, Leeds, LS1 4AB'}},
    {customer_snapshot: {address_line_1: '22 Landlord Court', city: 'Manchester'}},
  );
  assert.equal(label, '8 Mill Lane');
});

test('the landlord’s address is never the subject’s property', () => {
  // The reported fault, stated directly.
  const label = resolveDocumentPropertyLabel(
    {pdfData: {propertyAddress: '8 Mill Lane, Leeds, LS1 4AB'}},
    {customer_snapshot: {address_line_1: '22 Landlord Court', city: 'Manchester'}},
  );
  assert.ok(!label.includes('Landlord Court'));
});

test('a terse first line is still qualified with the town', () => {
  assert.equal(
    resolveDocumentPropertyLabel({pdfData: {propertyAddress: 'Flat 2, 8 Mill Lane, Leeds, LS1 4AB'}}, null),
    'Flat 2, Leeds',
  );
});

test('no payload property falls back to the document row', () => {
  for (const payload of [null, undefined, {}, {pdfData: {}}, {pdfData: {propertyAddress: '  '}}]) {
    assert.equal(
      resolveDocumentPropertyLabel(payload as never, {
        job_address: {address_line_1: '12 Baker Street', city: 'London'},
      }),
      '12 Baker Street',
    );
  }
});

test('a subject never carries the whole joined address', () => {
  // CP12 used to pass the full string, so its subjects ran to four segments.
  const label = resolveDocumentPropertyLabel(
    {pdfData: {propertyAddress: '12 Baker Street, Flat 2, London, NW1 6XE'}},
    null,
  );
  assert.ok(!label.includes('NW1 6XE'), `subject label was ${label}`);
  assert.equal(label, '12 Baker Street');
});

test('shortenAddressLabel handles the shapes forms actually produce', () => {
  assert.equal(shortenAddressLabel('8 Mill Lane, Leeds, LS1 4AB'), '8 Mill Lane');
  assert.equal(shortenAddressLabel('8 Mill Lane'), '8 Mill Lane');
  assert.equal(shortenAddressLabel('Unit 5, Leeds'), 'Unit 5, Leeds');
  assert.equal(shortenAddressLabel(''), '');
  assert.equal(shortenAddressLabel(null), '');
  assert.equal(shortenAddressLabel('  ,  ,  '), '');
});
