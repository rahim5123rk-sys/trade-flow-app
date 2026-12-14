import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advance,
  completionText,
  formatRemaining,
  isComplete,
  secondsRemaining,
  sequenceFor,
  startActivity,
  stateFor,
  STAGES,
} from '../src/widgets/tightnessActivity';

/**
 * The tightness test Live Activity.
 *
 * Shaped around how the test is actually run rather than how the standard
 * writes it: the 2-minute test is the whole thing for most engineers, so it is
 * the default and the only control anyone needs to find.
 */
const NOW = Date.parse('2026-12-14T09:00:00.000Z');

// ─── The default is just the test ───────────────────────────────

test('starting with no options runs the 2-minute test alone', () => {
  const {sequence, state} = startActivity({now: NOW});

  assert.deepEqual(sequence, ['test']);
  assert.equal(state.stage, 'test');
  assert.equal(state.endsAt - state.startedAt, 120000);
  assert.equal(state.stepCount, 1);
  assert.equal(state.nextStage, null, 'nothing to advance to');
});

test('the optional stages come in procedure order', () => {
  assert.deepEqual(sequenceFor({letBy: true, stabilise: true}), ['let_by', 'stabilise', 'test']);
  assert.deepEqual(sequenceFor({letBy: true}), ['let_by', 'test']);
  assert.deepEqual(sequenceFor({stabilise: true}), ['stabilise', 'test']);
  assert.deepEqual(sequenceFor({}), ['test']);
});

test('the durations are the ones the standard gives', () => {
  // Let-by 1 min at 7–10 mbar, stabilisation 1 min, test a further 2 min.
  assert.equal(STAGES.let_by.seconds, 60);
  assert.equal(STAGES.stabilise.seconds, 60);
  assert.equal(STAGES.test.seconds, 120);
});

// ─── Advancing ──────────────────────────────────────────────────

test('a full sequence steps through and then ends', () => {
  const {sequence, state} = startActivity({letBy: true, stabilise: true, now: NOW});

  assert.equal(state.stage, 'let_by');
  assert.equal(state.step, 1);
  assert.equal(state.stepCount, 3);

  const second = advance(sequence, 'let_by', NOW + 90000);
  assert.equal(second?.stage, 'stabilise');
  assert.equal(second?.step, 2);

  const third = advance(sequence, 'stabilise', NOW + 200000);
  assert.equal(third?.stage, 'test');
  assert.equal(third?.step, 3);
  assert.equal(third?.nextStage, null);

  assert.equal(advance(sequence, 'test', NOW + 400000), null, 'the sequence is done');
});

test('the next stage starts when it starts, not when the last one ended', () => {
  // Between the let-by and stabilising the engineer raises the pressure, and
  // that takes as long as it takes. Assuming it follows immediately would
  // start the clock while they are still turning a tap.
  const {sequence} = startActivity({letBy: true, now: NOW});
  const late = advance(sequence, 'let_by', NOW + 300000);

  assert.equal(late?.startedAt, NOW + 300000);
  assert.equal(late?.endsAt, NOW + 300000 + 120000);
});

test('advancing from a stage not in the sequence yields nothing', () => {
  assert.equal(advance(['test'], 'let_by', NOW), null);
  assert.equal(stateFor(['test'], 'stabilise', NOW), null);
});

// ─── The countdown ──────────────────────────────────────────────

test('remaining counts down and floors at zero', () => {
  const {state} = startActivity({now: NOW});

  assert.equal(secondsRemaining(state, NOW), 120);
  assert.equal(secondsRemaining(state, NOW + 60000), 60);
  assert.equal(secondsRemaining(state, NOW + 120000), 0);
  assert.equal(secondsRemaining(state, NOW + 999999), 0, 'never negative');
});

test('completion is reached exactly on the end, not after', () => {
  const {state} = startActivity({now: NOW});
  assert.equal(isComplete(state, NOW + 119999), false);
  assert.equal(isComplete(state, NOW + 120000), true);
});

test('the clock reads as minutes and seconds', () => {
  assert.equal(formatRemaining(120), '2:00');
  assert.equal(formatRemaining(84), '1:24');
  assert.equal(formatRemaining(9), '0:09');
  assert.equal(formatRemaining(0), '0:00');
  assert.equal(formatRemaining(-5), '0:00');
});

// ─── What it says at the end ────────────────────────────────────

test('it states the fact and stops', () => {
  // It does not tell an engineer to read their gauge, and it does not offer a
  // verdict — the activity times the test, it does not assess it.
  const done = completionText('test');
  assert.equal(done, 'Two minutes up');
  assert.ok(!/gauge/i.test(done));
  assert.ok(!/pass|fail/i.test(done));
});

test('the optional stages name themselves when they finish', () => {
  assert.equal(completionText('let_by'), 'Let-by done');
  assert.equal(completionText('stabilise'), 'Stabilising done');
});

test('every stage has a label and a line of detail', () => {
  for (const spec of Object.values(STAGES)) {
    assert.ok(spec.label.length > 0);
    assert.ok(spec.detail.length > 0, `${spec.stage} needs a detail line`);
    assert.ok(spec.seconds > 0);
  }
});

// ─── Resuming ───────────────────────────────────────────────────

test('resuming puts the real remainder on the Lock Screen, not a fresh 2:00', () => {
  // The on-screen stopwatch can be paused. Starting the activity again with a
  // full two minutes would have the Island disagree with the phone in the
  // engineer's hand.
  const {state} = startActivity({now: NOW, remainingMs: 74000});

  assert.equal(state.endsAt - state.startedAt, 74000);
  assert.equal(secondsRemaining(state, NOW), 74);
});

test('a remainder of nothing is already complete, not negative', () => {
  const {state} = startActivity({now: NOW, remainingMs: -5000});
  assert.equal(state.endsAt, NOW);
  assert.equal(isComplete(state, NOW), true);
});

test('an unspecified remainder still means the full stage', () => {
  assert.equal(stateFor(['test'], 'test', NOW)?.endsAt, NOW + 120000);
  assert.equal(stateFor(['test'], 'test', NOW, undefined)?.endsAt, NOW + 120000);
});
