import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addressLine,
  buildWidgetSnapshot,
  relativeLabel,
  type SnapshotJob,
} from '../src/widgets/snapshot';

/**
 * What the next-job widget shows.
 *
 * Getting "next" wrong means an engineer glances at their phone and drives to
 * the wrong house, so the edge cases matter more than the happy path: a job
 * they are late for, a day that is finished, a completed job sitting earlier
 * in the list.
 *
 * NOW is fixed at 08:35 on Monday 14 December 2026, local time.
 */
const NOW = new Date(2026, 11, 14, 8, 35, 0).getTime();
const at = (h: number, m = 0, dayOffset = 0) =>
  new Date(2026, 11, 14 + dayOffset, h, m, 0).getTime();

const job = (over: Partial<SnapshotJob> & {scheduled_date: number}): SnapshotJob => ({
  id: `j${over.scheduled_date}`,
  reference: 'JR-0001',
  title: 'Boiler service',
  status: 'pending',
  customer_snapshot: {
    name: 'Mrs Patel',
    address_line_1: '8 Mill Lane',
    city: 'Leeds',
    postal_code: 'LS1 4AB',
    phone: '07700 900123',
  },
  ...over,
});

// ─── Which job is next ──────────────────────────────────────────

test('the next job is the earliest one still to come', () => {
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(14, 0)}),
    job({scheduled_date: at(9, 0)}),
    job({scheduled_date: at(11, 30)}),
  ], NOW);

  assert.equal(snap.nextJob?.time, '09:00');
  assert.equal(snap.remainingToday, 3);
});

test('a job you are late for still shows, as "now"', () => {
  // An engineer running twenty minutes behind wants the address of the job
  // they are driving to, not the one after it.
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(8, 15)}),
    job({scheduled_date: at(11, 0)}),
  ], NOW);

  assert.equal(snap.nextJob?.time, '08:15');
  assert.equal(snap.nextJob?.relative, 'Now');
});

test('a job more than an hour past is behind you', () => {
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(7, 0)}),
    job({scheduled_date: at(11, 0)}),
  ], NOW);
  assert.equal(snap.nextJob?.time, '11:00');
});

test('finished and cancelled jobs are skipped whatever their time', () => {
  for (const status of ['complete', 'Completed', 'paid', 'cancelled', 'PAID']) {
    const snap = buildWidgetSnapshot([
      job({scheduled_date: at(9, 0), status}),
      job({scheduled_date: at(13, 0)}),
    ], NOW);
    assert.equal(snap.nextJob?.time, '13:00', `${status} should be skipped`);
  }
});

test('in-progress jobs are not skipped', () => {
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(8, 30), status: 'in_progress'}),
  ], NOW);
  assert.equal(snap.nextJob?.time, '08:30');
});

test('when today is done, tomorrow shows rather than nothing', () => {
  // A blank widget at four in the afternoon is wasted space.
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(9, 0), status: 'complete'}),
    job({scheduled_date: at(8, 0, 1)}),
  ], NOW);

  assert.equal(snap.nextJob?.today, false);
  assert.equal(snap.nextJob?.relative, 'Tomorrow 08:00');
  assert.equal(snap.remainingToday, 0);
});

test('a finished day and an empty day read differently', () => {
  const done = buildWidgetSnapshot([job({scheduled_date: at(9, 0), status: 'complete'})], NOW);
  assert.equal(done.emptyReason, 'day_done');

  const never = buildWidgetSnapshot([], NOW);
  assert.equal(never.emptyReason, 'none_scheduled');
  assert.equal(never.nextJob, null);
});

test('remainingToday counts only today, not tomorrow', () => {
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(9, 0)}),
    job({scheduled_date: at(15, 0)}),
    job({scheduled_date: at(9, 0, 1)}),
  ], NOW);
  assert.equal(snap.remainingToday, 2);
});

test('jobs with no date are ignored rather than crashing', () => {
  const snap = buildWidgetSnapshot([
    {...job({scheduled_date: at(9, 0)}), scheduled_date: null},
    job({scheduled_date: at(10, 0)}),
  ], NOW);
  assert.equal(snap.nextJob?.time, '10:00');
});

test('no jobs at all is handled', () => {
  for (const input of [null, undefined, []]) {
    const snap = buildWidgetSnapshot(input as never, NOW);
    assert.equal(snap.nextJob, null);
    assert.equal(snap.remainingToday, 0);
  }
});

// ─── The relative label ─────────────────────────────────────────

test('minutes, then hours, then the clock', () => {
  assert.equal(relativeLabel(at(8, 50), NOW), 'In 15 min');
  assert.equal(relativeLabel(at(9, 35), NOW), 'In 1 hr');
  assert.equal(relativeLabel(at(10, 5), NOW), 'In 1 hr 30 min');
  // Past a few hours the arithmetic stops being the hard part.
  assert.equal(relativeLabel(at(16, 0), NOW), '16:00');
});

test('tomorrow and beyond are dated', () => {
  assert.equal(relativeLabel(at(8, 0, 1), NOW), 'Tomorrow 08:00');
  assert.match(relativeLabel(at(8, 0, 3), NOW), /Thu/);
});

// ─── The address ────────────────────────────────────────────────

test('the address is one line, built from the parts', () => {
  assert.equal(
    addressLine({address_line_1: '8 Mill Lane', city: 'Leeds', postal_code: 'LS1 4AB'}),
    '8 Mill Lane, Leeds, LS1 4AB',
  );
});

test('a customer named after the property does not print twice', () => {
  // Same problem the invoice had, and worse here: a widget has three lines.
  const snap = buildWidgetSnapshot([
    job({
      scheduled_date: at(9, 0),
      customer_snapshot: {name: '8 Mill Lane', address_line_1: '8 Mill Lane', phone: ''},
    }),
  ], NOW);

  assert.equal(snap.nextJob?.customer, '8 Mill Lane');
  assert.equal(snap.nextJob?.address, '', 'the duplicate line is suppressed');
  assert.equal(snap.nextJob?.mapsQuery, '8 Mill Lane', 'but Maps still gets somewhere to go');
});

test('"No address provided" is not shown as an address', () => {
  assert.equal(addressLine({address: 'No address provided'}), '');
  assert.equal(addressLine({}), '');
  assert.equal(addressLine(null), '');
});

test('the combined address is the fallback when parts are missing', () => {
  assert.equal(addressLine({address: '8 Mill Lane, Leeds'}), '8 Mill Lane, Leeds');
});

test('a job with no customer still renders', () => {
  const snap = buildWidgetSnapshot([
    job({scheduled_date: at(9, 0), customer_snapshot: null}),
  ], NOW);
  assert.equal(snap.nextJob?.customer, 'No customer');
  assert.equal(snap.nextJob?.phone, '');
});

test('the snapshot is versioned, so an old widget can refuse politely', () => {
  assert.equal(buildWidgetSnapshot([], NOW).version, 1);
});

test('every relative label is capitalised, including the handwritten ones', () => {
  // "Mon 21 Dec" arrives capitalised from the date formatter, so a lowercase
  // "tomorrow" beside it reads as a bug — which is how it was reported.
  const labels = [
    relativeLabel(at(7, 0), NOW),        // started
    relativeLabel(at(8, 35), NOW),       // now
    relativeLabel(at(8, 50), NOW),       // in 15 min
    relativeLabel(at(9, 35), NOW),       // in 1 hr
    relativeLabel(at(16, 0), NOW),       // 16:00
    relativeLabel(at(8, 0, 1), NOW),     // tomorrow
    relativeLabel(at(8, 0, 3), NOW),     // Thu 18 Dec
  ];
  for (const label of labels) {
    const first = label[0];
    assert.equal(first, first.toUpperCase(), `"${label}" starts lower case`);
  }
});

// ─── The run behind the next one ────────────────────────────────

test('the jobs after the next one come through, in order', () => {
  // The large widget had its content in the top third and nothing below it.
  const snap = buildWidgetSnapshot([
    job({id: 'a', scheduled_date: at(9, 0)}),
    job({id: 'b', scheduled_date: at(11, 30)}),
    job({id: 'c', scheduled_date: at(14, 0)}),
  ], NOW);

  assert.equal(snap.nextJob?.id, 'a');
  assert.deepEqual(snap.upcoming.map(j => j.id), ['b', 'c']);
});

test('the run never repeats the job already shown as the hero', () => {
  const snap = buildWidgetSnapshot([job({id: 'only', scheduled_date: at(9, 0)})], NOW);
  assert.equal(snap.nextJob?.id, 'only');
  assert.deepEqual(snap.upcoming, []);
});

test('the run stops at four, however many are booked', () => {
  const many = Array.from({length: 12}, (_, i) =>
    job({id: `j${i}`, scheduled_date: at(8 + i, 0)}));
  const snap = buildWidgetSnapshot(many, NOW);
  assert.equal(snap.upcoming.length, 4);
});

test('finished jobs stay out of the run too', () => {
  const snap = buildWidgetSnapshot([
    job({id: 'a', scheduled_date: at(9, 0)}),
    job({id: 'done', scheduled_date: at(10, 0), status: 'complete'}),
    job({id: 'b', scheduled_date: at(11, 0)}),
  ], NOW);
  assert.deepEqual(snap.upcoming.map(j => j.id), ['b']);
});

test('a label that already carries the time says so', () => {
  // "Tomorrow 10:00" with a second "10:00" underneath it is what the medium
  // widget was showing.
  const tomorrow = buildWidgetSnapshot([job({scheduled_date: at(10, 0, 1)})], NOW);
  assert.equal(tomorrow.nextJob?.relative, 'Tomorrow 10:00');
  assert.equal(tomorrow.nextJob?.relativeIncludesTime, true);

  const soon = buildWidgetSnapshot([job({scheduled_date: at(8, 50)})], NOW);
  assert.equal(soon.nextJob?.relative, 'In 15 min');
  assert.equal(soon.nextJob?.relativeIncludesTime, false);
});
