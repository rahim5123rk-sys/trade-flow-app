import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateForPicker,
  formatHumanDate,
  parseHumanDate,
  parseHumanDateMs,
} from '../src/utils/humanDate';

test('formats the canonical stored form', () => {
  assert.equal(formatHumanDate(new Date(2026, 7, 1)), '1 August 2026');
  assert.equal(formatHumanDate(new Date(2026, 11, 25)), '25 December 2026');
});

test('round-trips its own output', () => {
  const original = new Date(2026, 2, 9);
  const parsed = parseHumanDate(formatHumanDate(original));
  assert.ok(parsed);
  assert.equal(parsed!.getFullYear(), 2026);
  assert.equal(parsed!.getMonth(), 2);
  assert.equal(parsed!.getDate(), 9);
});

test('parses the canonical form case-insensitively', () => {
  const parsed = parseHumanDate('1 august 2026');
  assert.equal(parsed?.getMonth(), 7);
  assert.equal(parsed?.getDate(), 1);
});

test('tolerates dates typed while these were free-text fields', () => {
  // Rows exist from before the picker; they must still open a sensible date.
  assert.equal(parseHumanDate('2026-08-01')?.getFullYear(), 2026);
  assert.ok(parseHumanDate('Aug 1 2026'));
});

test('rejects an impossible date rather than rolling it forward', () => {
  // JS would turn this into 3 March. An invoice must not silently re-date.
  assert.equal(parseHumanDate('31 February 2026'), null);
  assert.equal(parseHumanDate('32 January 2026'), null);
});

test('rejects an unknown month', () => {
  assert.equal(parseHumanDate('1 Smarch 2026'), null);
});

test('empty and unreadable values give null, never an Invalid Date', () => {
  assert.equal(parseHumanDate(''), null);
  assert.equal(parseHumanDate('   '), null);
  assert.equal(parseHumanDate(null), null);
  assert.equal(parseHumanDate(undefined), null);
  assert.equal(parseHumanDate('whenever'), null);
});

test('parseHumanDateMs yields epoch ms or null, so reminders never get NaN', () => {
  assert.equal(parseHumanDateMs('1 August 2026'), new Date(2026, 7, 1).getTime());
  assert.equal(parseHumanDateMs('rubbish'), null);
  assert.equal(parseHumanDateMs(''), null);
});

test('dateForPicker opens on the stored date when there is one', () => {
  const seeded = dateForPicker('1 August 2026');
  assert.equal(seeded.getFullYear(), 2026);
  assert.equal(seeded.getMonth(), 7);
  assert.equal(seeded.getDate(), 1);
});

test('dateForPicker falls back to today when empty', () => {
  const today = new Date();
  const seeded = dateForPicker('');
  assert.equal(seeded.toDateString(), today.toDateString());
});

test('dateForPicker can open ahead, so a due date is not today', () => {
  const seeded = dateForPicker('', 30);
  const expected = new Date();
  expected.setDate(expected.getDate() + 30);
  assert.equal(seeded.toDateString(), expected.toDateString());
});

test('dateForPicker ignores an unreadable stored value', () => {
  const seeded = dateForPicker('not a date', 7);
  const expected = new Date();
  expected.setDate(expected.getDate() + 7);
  assert.equal(seeded.toDateString(), expected.toDateString());
});
