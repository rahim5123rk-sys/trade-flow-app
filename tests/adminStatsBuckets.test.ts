import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketByWeek,
  bucketSeries,
  countByField,
  emptyWeeks,
  weekStart,
} from '../supabase/functions/_shared/admin-stats-buckets';

// A fixed "now" so the series is deterministic. 2026-12-08 is a Tuesday.
const NOW = new Date('2026-12-08T12:00:00.000Z');

test('weeks start on Monday', () => {
  assert.equal(weekStart('2026-12-08T12:00:00Z'), '2026-12-07', 'Tuesday -> Monday');
  assert.equal(weekStart('2026-12-07T00:00:00Z'), '2026-12-07', 'Monday -> itself');
});

test('Sunday belongs to the week that began the previous Monday', () => {
  // The boundary a naive implementation gets wrong: JS getUTCDay() makes
  // Sunday 0, which would start a new week a day early.
  assert.equal(weekStart('2026-12-13T23:59:59Z'), '2026-12-07');
  assert.equal(weekStart('2026-12-14T00:00:00Z'), '2026-12-14', 'next Monday is a new week');
});

test('an unparseable date throws rather than producing a bogus bucket', () => {
  assert.throws(() => weekStart('not a date'), /unparseable date/);
});

test('the window is continuous, so a quiet week shows as zero', () => {
  const weeks = emptyWeeks(84, NOW);
  assert.equal(weeks.size, 13, '12 weeks plus the current one');
  for (const count of weeks.values()) assert.equal(count, 0);
});

test('rows are counted into their week, oldest first', () => {
  const series = bucketByWeek([
    {created_at: '2026-12-08T09:00:00Z'},
    {created_at: '2026-12-09T09:00:00Z'},
    {created_at: '2026-12-01T09:00:00Z'},
  ], 84, NOW);

  const byWeek = Object.fromEntries(series.map((s) => [s.week, s.count]));
  assert.equal(byWeek['2026-12-07'], 2);
  assert.equal(byWeek['2026-11-30'], 1);
  assert.deepEqual([...series].sort((a, b) => a.week.localeCompare(b.week)), series,
    'already in ascending week order');
});

test('rows outside the window are ignored, not clamped into an edge bucket', () => {
  // Clamping would pile years of history onto the first column and make the
  // chart unreadable.
  const series = bucketByWeek([{created_at: '2020-01-01T00:00:00Z'}], 84, NOW);
  assert.equal(series.reduce((sum, s) => sum + s.count, 0), 0);
});

test('missing and malformed timestamps are skipped, not fatal', () => {
  // This runs over whatever is in the database, including rows written before
  // some columns existed.
  const series = bucketByWeek([
    {created_at: null},
    {created_at: undefined},
    {created_at: 'rubbish'},
    {created_at: '2026-12-08T09:00:00Z'},
  ] as any, 84, NOW);
  assert.equal(series.reduce((sum, s) => sum + s.count, 0), 1);
});

test('no rows still yields a full series', () => {
  assert.equal(bucketByWeek([], 84, NOW).length, 13);
  assert.equal(bucketByWeek(null, 84, NOW).length, 13);
  assert.equal(bucketByWeek(undefined, 84, NOW).length, 13);
});

test('countByField groups commonest first', () => {
  const rows = [
    {type: 'cp12'}, {type: 'invoice'}, {type: 'cp12'}, {type: 'cp12'}, {type: 'quote'},
  ];
  assert.deepEqual(countByField(rows, 'type'), [
    {type: 'cp12', count: 3},
    {type: 'invoice', count: 1},
    {type: 'quote', count: 1},
  ]);
});

test('countByField labels missing values rather than dropping them', () => {
  const rows = [{type: null}, {type: ''}, {type: 'cp12'}] as any;
  const counted = countByField(rows, 'type');
  assert.deepEqual(counted.find((c) => c.type === 'unknown'), {type: 'unknown', count: 2});
});

test('countByField on nothing is empty, not a throw', () => {
  assert.deepEqual(countByField(null, 'type'), []);
  assert.deepEqual(countByField([], 'type'), []);
});

// ─── Granularity follows the range ─────────────────────────────────

test('short ranges bucket by day', () => {
  const {granularity, points} = bucketSeries([{created_at: '2026-12-08T09:00:00Z'}], 7, NOW);
  assert.equal(granularity, 'day');
  assert.equal(points.length, 8, '7 days plus today');
  assert.equal(points.find(p => p.week === '2026-12-08').count, 1);
});

test('long ranges bucket by week', () => {
  // A year of daily points is ~365 columns in a few hundred pixels.
  const {granularity, points} = bucketSeries([], 365, NOW);
  assert.equal(granularity, 'week');
  assert.ok(points.length < 60, `${points.length} weekly points, not 365 daily`);
});

test('the day/week boundary is at 31 days', () => {
  assert.equal(bucketSeries([], 28, NOW).granularity, 'day');
  assert.equal(bucketSeries([], 84, NOW).granularity, 'week');
});

test('daily buckets are continuous and skip junk like weekly ones', () => {
  const {points} = bucketSeries([
    {created_at: null},
    {created_at: 'rubbish'},
    {created_at: '2026-12-07T23:59:00Z'},
    {created_at: '2026-12-08T00:00:01Z'},
  ] as any, 7, NOW);
  assert.equal(points.reduce((s, p) => s + p.count, 0), 2);
  assert.equal(points.find(p => p.week === '2026-12-07').count, 1, 'UTC day boundary respected');
});
