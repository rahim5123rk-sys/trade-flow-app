import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceLineFromDocument,
  describeAppliances,
  describeWorkDone,
  documentFormLabel,
} from '../src/utils/invoiceFromDocument';

/**
 * Invoicing a finished certificate.
 *
 * The description is HTML held in a line item and edited by
 * RichTextLineInput, whose sanitiser allows only a short tag list. These
 * assert the output stays inside it, and that a half-filled form — which is
 * most of them, since few fields are mandatory — still produces a sentence
 * rather than punctuation with nothing between it.
 */

const cp12 = {
  kind: 'cp12',
  data: {
    inspectionDate: '8 December 2026',
    appliances: [{
      type: 'Boiler', make: 'Worcester', model: 'Greenstar 30i', location: 'Kitchen',
    }],
  },
};

test('a CP12 names the work, the appliance and the date', () => {
  const line = buildInvoiceLineFromDocument({reference: 'REF-0042'}, cp12);
  assert.match(line.description, /Landlord gas safety inspection/);
  assert.match(line.description, /Boiler — Worcester Greenstar 30i \(Kitchen\)/);
  assert.match(line.description, /Inspected 8 December 2026/);
  assert.match(line.description, /Gas Safety Certificate REF-0042/);
});

test('a service record says it was serviced, not inspected', () => {
  const line = buildInvoiceLineFromDocument(
    {reference: 'SR-0003'},
    {kind: 'service_record', data: {serviceDate: '1 August 2026', appliances: []}},
  );
  assert.match(line.description, /Appliance service/);
  assert.match(line.description, /Serviced 1 August 2026/);
  assert.ok(!/Inspected/.test(line.description));
});

test('every form type gets its own wording', () => {
  const cases: Array<[string, string, RegExp]> = [
    ['commissioning', 'commissioningDate', /Commissioned/],
    ['decommissioning', 'decommissionDate', /Decommissioned/],
    ['warning_notice', 'issueDate', /Issued/],
    ['breakdown_report', 'reportDate', /Attended/],
    ['installation_cert', 'installationDate', /Installed/],
  ];
  for (const [kind, dateKey, verb] of cases) {
    const line = buildInvoiceLineFromDocument(
      {reference: 'REF-0001'},
      {kind, data: {[dateKey]: '3 March 2026', appliances: []}},
    );
    assert.match(line.description, verb, `${kind} should say ${verb}`);
    assert.match(line.description, /3 March 2026/, `${kind} should carry its date`);
  }
});

test('work carried out is billed, because it is the billable sentence', () => {
  const line = buildInvoiceLineFromDocument({reference: 'BR-0007'}, {
    kind: 'breakdown_report',
    data: {
      reportDate: '2 February 2026',
      appliances: [{
        type: 'Boiler', make: 'Vaillant', model: 'ecoTEC',
        remedialActionTaken: 'Replaced the diverter valve and re-tested',
      }],
    },
  });
  assert.match(line.description, /Work carried out: Replaced the diverter valve and re-tested/);
});

test('defects are mentioned when no remedial action was recorded', () => {
  const lines = describeWorkDone([{defectsFound: 'Flue seal perished'}]);
  assert.deepEqual(lines, ['Defects found: Flue seal perished']);
});

test('remedial action wins over defects, so the line is not duplicated', () => {
  const lines = describeWorkDone([{
    defectsFound: 'Flue seal perished', remedialActionTaken: 'Replaced the seal',
  }]);
  assert.deepEqual(lines, ['Work carried out: Replaced the seal']);
});

test('a blank appliance does not produce dangling punctuation', () => {
  assert.deepEqual(describeAppliances([{type: '', make: '', model: '', location: ''}]), ['Appliance']);
  assert.deepEqual(describeAppliances([{type: 'Cooker', make: '', model: '', location: ''}]), ['Cooker']);
  assert.deepEqual(
    describeAppliances([{type: 'Fire', make: 'Valor', model: '', location: 'Lounge'}]),
    ['Fire — Valor (Lounge)'],
  );
});

test('a payload with no appliances array is survivable', () => {
  for (const data of [{}, {appliances: null}, {appliances: 'nope'}]) {
    assert.deepEqual(describeAppliances((data as any).appliances), []);
    const line = buildInvoiceLineFromDocument({reference: 'X'}, {kind: 'cp12', data});
    assert.match(line.description, /Landlord gas safety inspection/);
  }
});

test('an entirely missing payload still produces a usable line', () => {
  // A gas form saved before locked payloads existed, or a corrupted
  // payment_info: the document type and reference are still known.
  const line = buildInvoiceLineFromDocument(
    {reference: 'REF-0009', type: 'cp12', issue_date: '9 September 2026'},
    null,
  );
  assert.match(line.description, /Landlord gas safety inspection/);
  assert.match(line.description, /Inspected 9 September 2026/);
  assert.match(line.description, /REF-0009/);
});

test('the description only uses tags RichTextLineInput allows', () => {
  const line = buildInvoiceLineFromDocument({reference: 'REF-1'}, cp12);
  const tags = [...line.description.matchAll(/<\/?([a-z]+)[^>]*>/gi)].map(m => m[1].toLowerCase());
  const allowed = new Set(['b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'br', 'p', 'div']);
  for (const tag of tags) {
    assert.ok(allowed.has(tag), `<${tag}> is not in the sanitiser's allowlist`);
  }
});

test('appliance text is escaped, so a model name cannot inject markup', () => {
  const line = buildInvoiceLineFromDocument({reference: 'R'}, {
    kind: 'service_record',
    data: {appliances: [{type: 'Boiler', make: 'A & B', model: '<script>x</script>'}]},
  });
  assert.match(line.description, /A &amp; B/);
  assert.ok(!line.description.includes('<script>'));
});

test('the seed line is quantity 1 at no price', () => {
  // Only the engineer knows what they charge; everything else is known.
  const line = buildInvoiceLineFromDocument({reference: 'R'}, cp12);
  assert.equal(line.quantity, 1);
  assert.equal(line.unitPrice, 0);
  assert.equal(line.vatPercent, 0);
});

test('an unknown kind falls back to a generic label', () => {
  assert.equal(documentFormLabel('something_new'), 'Certificate');
  const line = buildInvoiceLineFromDocument({reference: 'R'}, {kind: 'something_new', data: {}});
  assert.match(line.description, /Certificate/);
});
