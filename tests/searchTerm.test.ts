import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSearchTerm, numericPart } from '../src/utils/search';

test('sanitizeSearchTerm strips PostgREST-breaking characters', () => {
  assert.equal(sanitizeSearchTerm('Smith, John (Ltd)*'), 'Smith John Ltd');
  assert.equal(sanitizeSearchTerm('  EC1A  1BB  '), 'EC1A 1BB');
  assert.equal(sanitizeSearchTerm(',,,'), '');
});

test('numericPart extracts integers from mixed input', () => {
  assert.equal(numericPart('INV-0042'), 42);
  assert.equal(numericPart('42'), 42);
  assert.equal(numericPart('no digits'), null);
  assert.equal(numericPart(''), null);
});
