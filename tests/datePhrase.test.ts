import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWhenPhrase} from '../supabase/functions/_shared/datePhrase';

/**
 * What an engineer actually says.
 *
 * These are the real phrases, not a developer's idea of a date format. The old
 * parser took "2026-12-18" plus "09:00" and refused everything else, which
 * handed the job of computing a date to the model — and a model has to know
 * today's date and the engineer's timezone to get it right.
 *
 * NOW is fixed so these do not depend on the clock: Friday 11 December 2026,
 * 3pm London (GMT in December, so UTC+0).
 */
const NOW = Date.parse('2026-12-11T15:00:00.000Z');
const at = (phrase: string) => parseWhenPhrase(phrase, {now: NOW});

/** The London wall-clock reading of a result, for assertions. */
function london(timestamp: number) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(timestamp));
}

// ─── The phrases from the brief ─────────────────────────────────

test('"book in a job at 9pm tomorrow"', () => {
  const when = at('book in a job at 9pm tomorrow');
  assert.ok(when, 'should parse');
  assert.match(london(when.timestamp), /Sat, 12\/12\/2026, 21:00/);
  assert.equal(when.assumedTime, false);
});

test('"9pm tomorrow" and "tomorrow at 9pm" agree', () => {
  assert.equal(at('9pm tomorrow')!.timestamp, at('tomorrow at 9pm')!.timestamp);
});

test('"book Adil Tuesday 11am"', () => {
  // Friday the 11th → the coming Tuesday is the 15th.
  const when = at('book Adil Tuesday 11am');
  assert.match(london(when!.timestamp), /Tue, 15\/12\/2026, 11:00/);
});

test('"tomorrow" with no time assumes 9am and says so', () => {
  const when = at('book a service tomorrow');
  assert.match(london(when!.timestamp), /Sat, 12\/12\/2026, 09:00/);
  assert.equal(when!.assumedTime, true, 'the caller needs to know the time was a guess');
});

test('the resolved string is readable, for echoing back', () => {
  // A relative date is a guess about intent, so it has to be visible.
  assert.equal(at('9pm tomorrow')!.resolved, 'Saturday, 12 December 2026 at 9:00pm');
  assert.equal(at('tuesday 11am')!.resolved, 'Tuesday, 15 December 2026 at 11:00am');
});

// ─── Times ──────────────────────────────────────────────────────

test('12-hour times, with and without minutes', () => {
  assert.match(london(at('tomorrow 9am')!.timestamp), /09:00/);
  assert.match(london(at('tomorrow 9pm')!.timestamp), /21:00/);
  assert.match(london(at('tomorrow 9:30pm')!.timestamp), /21:30/);
  assert.match(london(at('tomorrow 9.30pm')!.timestamp), /21:30/);
  assert.match(london(at('tomorrow at 7 am')!.timestamp), /07:00/);
});

test('noon and midnight do not wrap', () => {
  // 12pm is 12:00 and 12am is 00:00, which naive modulo arithmetic inverts.
  assert.match(london(at('tomorrow 12pm')!.timestamp), /12:00/);
  assert.match(london(at('tomorrow 12am')!.timestamp), /00:00/);
});

test('24-hour times', () => {
  assert.match(london(at('tomorrow 14:30')!.timestamp), /14:30/);
  assert.match(london(at('tomorrow 07:05')!.timestamp), /07:05/);
});

test('spoken times', () => {
  assert.match(london(at('tomorrow morning')!.timestamp), /09:00/);
  assert.match(london(at('tomorrow afternoon')!.timestamp), /13:00/);
  assert.match(london(at('tomorrow evening')!.timestamp), /18:00/);
  assert.match(london(at('midday tomorrow')!.timestamp), /12:00/);
});

test('"tonight" carries both the day and the time', () => {
  assert.match(london(at('fit it in tonight')!.timestamp), /Fri, 11\/12\/2026, 18:00/);
});

test('a bare number is not a time', () => {
  // "book 2 jobs tomorrow" must not become 02:00.
  const when = at('book 2 jobs tomorrow');
  assert.match(london(when!.timestamp), /09:00/);
  assert.equal(when!.assumedTime, true);
});

// ─── Days ───────────────────────────────────────────────────────

test('today, tomorrow, and the day after', () => {
  assert.match(london(at('today 4pm')!.timestamp), /Fri, 11\/12\/2026/);
  assert.match(london(at('tomorrow 4pm')!.timestamp), /Sat, 12\/12\/2026/);
  assert.match(london(at('day after tomorrow 4pm')!.timestamp), /Sun, 13\/12\/2026/);
});

test('a weekday means the next one, not today', () => {
  // Said on a Friday, "Friday" means next Friday. Someone who means today
  // says "today", and resolving to today risks a time already past.
  assert.match(london(at('friday 10am')!.timestamp), /Fri, 18\/12\/2026/);
  assert.match(london(at('monday 10am')!.timestamp), /Mon, 14\/12\/2026/);
  assert.match(london(at('sunday 10am')!.timestamp), /Sun, 13\/12\/2026/);
});

test('short weekday names work', () => {
  assert.equal(at('tues 11am')!.timestamp, at('tuesday 11am')!.timestamp);
  assert.equal(at('weds 11am')!.timestamp, at('wednesday 11am')!.timestamp);
  assert.equal(at('thurs 11am')!.timestamp, at('thursday 11am')!.timestamp);
});

test('relative spans', () => {
  assert.match(london(at('in 3 days at 10am')!.timestamp), /Mon, 14\/12\/2026/);
  assert.match(london(at('in 2 weeks at 10am')!.timestamp), /Fri, 25\/12\/2026/);
});

test('explicit dates, in UK order', () => {
  // 18/12 is the eighteenth of December, not the twelfth of June.
  assert.match(london(at('18/12 at 10am')!.timestamp), /Fri, 18\/12\/2026/);
  assert.match(london(at('2026-12-18 at 10am')!.timestamp), /Fri, 18\/12\/2026/);
  assert.match(london(at('18 December at 10am')!.timestamp), /Fri, 18\/12\/2026/);
  assert.match(london(at('18th Dec at 10am')!.timestamp), /Fri, 18\/12\/2026/);
});

test('a month already past means next year', () => {
  // "book 3 January" said in December is three weeks away, not eleven months
  // ago.
  assert.match(london(at('3 January at 10am')!.timestamp), /03\/01\/2027/);
});

// ─── British Summer Time ────────────────────────────────────────

test('a summer time is the engineer’s wall clock, not UTC', () => {
  // The bug this prevents: Date.UTC() for "9pm" in July books 21:00 UTC,
  // which is 22:00 for the engineer. Every summer job an hour out.
  const july = Date.parse('2026-07-10T12:00:00.000Z');
  const when = parseWhenPhrase('tomorrow 9pm', {now: july});
  assert.match(london(when!.timestamp), /21:00/, 'should read 21:00 in London');
  // 21:00 BST is 20:00 UTC.
  assert.equal(new Date(when!.timestamp).getUTCHours(), 20);
});

test('a winter time has no offset to apply', () => {
  const when = at('tomorrow 9pm');
  assert.equal(new Date(when!.timestamp).getUTCHours(), 21);
});

test('the clocks going forward does not shift the booking', () => {
  // UK clocks move on the last Sunday of March — 29 March in 2026.
  const before = Date.parse('2026-03-27T12:00:00.000Z');
  const when = parseWhenPhrase('in 3 days at 10am', {now: before});
  assert.match(london(when!.timestamp), /30\/03\/2026, 10:00/);
});

// ─── Refusing rather than guessing ──────────────────────────────

test('no date at all is null, never today', () => {
  // A job silently booked for today is worse than a request that comes back
  // asking which day.
  for (const phrase of ['', '   ', 'book a job', 'at 9pm', 'invoice Sajid £130', 'soon', 'asap']) {
    assert.equal(at(phrase), null, `"${phrase}" should not resolve to a date`);
  }
});

test('non-strings are null', () => {
  for (const value of [null, undefined, 42, {}, []]) {
    assert.equal(parseWhenPhrase(value, {now: NOW}), null);
  }
});

test('capitalisation and padding do not matter', () => {
  assert.equal(at('  9PM Tomorrow ')!.timestamp, at('9pm tomorrow')!.timestamp);
});

test('a full sentence parses the same as the bare phrase', () => {
  // What arrives is a sentence, because that is what was said.
  assert.equal(
    at('can you book in a boiler service for Adil on Tuesday at 11am please')!.timestamp,
    at('tuesday 11am')!.timestamp,
  );
});
