import test from 'node:test';
import assert from 'node:assert/strict';
import {getWeekDays, startOfWeek} from '../src/utils/weekDays';

/**
 * The week strip on the calendar.
 *
 * Reported as "make sure calendar includes sat and sunday as part of the
 * week" — which it did, in the sense that all seven boxes were drawn. What it
 * did not do was keep the weekend together: a Sunday-first week puts the
 * Sunday just gone at the front and pushes the Sunday coming into next week.
 */
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const names = (days: Date[]) => days.map(d => SHORT[d.getDay()]);

test('the week runs Monday to Sunday', () => {
  const week = getWeekDays(new Date(2026, 11, 16)); // a Wednesday
  assert.deepEqual(names(week), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
});

test('the weekend stays together at the end, whichever day you are on', () => {
  // The bug: on a Friday, Saturday was in this week and Sunday was not.
  for (let day = 14; day <= 20; day++) {
    const week = getWeekDays(new Date(2026, 11, day));
    assert.deepEqual(names(week).slice(5), ['Sat', 'Sun'],
                     `week containing Dec ${day} splits the weekend`);
  }
});

test('every day of one week resolves to the same seven days', () => {
  const monday = getWeekDays(new Date(2026, 11, 14)).map(d => d.getDate());
  for (let day = 14; day <= 20; day++) {
    assert.deepEqual(getWeekDays(new Date(2026, 11, day)).map(d => d.getDate()), monday,
                     `Dec ${day} belongs to a different week`);
  }
});

test('Sunday belongs to the week that just ended, not the one starting', () => {
  // Sunday 20 December should sit at the end of the week beginning Monday 14,
  // not at the start of the week beginning Monday 21.
  const week = getWeekDays(new Date(2026, 11, 20));
  assert.equal(week[0].getDate(), 14);
  assert.equal(week[6].getDate(), 20);
});

test('it crosses month and year boundaries', () => {
  // Thursday 31 December 2026 → week of Monday 28 Dec to Sunday 3 Jan.
  const week = getWeekDays(new Date(2026, 11, 31));
  assert.equal(week[0].getDate(), 28);
  assert.equal(week[0].getMonth(), 11);
  assert.equal(week[6].getDate(), 3);
  assert.equal(week[6].getFullYear(), 2027);
});

test('the start of the week is midnight, so range filters include it', () => {
  const start = startOfWeek(new Date(2026, 11, 16, 23, 45));
  assert.equal(start.getHours(), 0);
  assert.equal(start.getMinutes(), 0);
  assert.equal(start.getSeconds(), 0);
  assert.equal(start.getMilliseconds(), 0);
});
