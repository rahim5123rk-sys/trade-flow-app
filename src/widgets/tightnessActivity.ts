// The tightness test Live Activity.
//
// The point of this is that both hands are on a gauge. Starting the timer is
// the last thing the engineer touches — after that it lives in the Dynamic
// Island and on the Lock Screen until the test is done.
//
// Shaped around how the test is actually run, not how the standard writes it:
// the 2-minute test is the whole thing for most people, so that is the default
// and the only control anyone has to find. Let-by and stabilisation are there
// for whoever wants to run the full sequence, behind a secondary control, and
// cost nothing when ignored.
//
// iOS counts down natively — a Live Activity renders a timer from an end date
// without the app waking to update it. So all this has to produce is which
// stage is running and when it ends; the countdown itself is free.

export type Stage = 'let_by' | 'stabilise' | 'test';

export interface StageSpec {
  stage: Stage;
  label: string;
  /** What the engineer is doing, shown under the countdown. */
  detail: string;
  seconds: number;
}

/**
 * Durations from IGEM/UP/1B Edition 4, via Gas Safe ISU 133: let-by held at
 * 7–10 mbar for 1 minute, temperature stabilisation for 1 minute, then a
 * further 2 minutes for the test proper.
 */
export const STAGES: Record<Stage, StageSpec> = {
  let_by: {
    stage: 'let_by',
    label: 'Let-by',
    detail: 'Held at 7–10 mbar',
    seconds: 60,
  },
  stabilise: {
    stage: 'stabilise',
    label: 'Stabilising',
    detail: 'At test pressure',
    seconds: 60,
  },
  test: {
    stage: 'test',
    label: 'Tightness test',
    detail: 'Under test',
    seconds: 120,
  },
};

export interface ActivityState {
  stage: Stage;
  label: string;
  detail: string;
  /** Epoch ms. iOS renders the countdown from this without further updates. */
  startedAt: number;
  endsAt: number;
  /** Which stage this is of the sequence being run, 1-based. */
  step: number;
  stepCount: number;
  /** The stage after this one, or null when this is the last. */
  nextStage: Stage | null;
}

/**
 * The stages to run.
 *
 * Just the test unless the full sequence is asked for. Ordered as the
 * procedure runs them, which is also the order they have to be offered in —
 * stabilising before the let-by would be meaningless.
 */
export function sequenceFor(options?: {letBy?: boolean; stabilise?: boolean}): Stage[] {
  const stages: Stage[] = [];
  if (options?.letBy) stages.push('let_by');
  if (options?.stabilise) stages.push('stabilise');
  stages.push('test');
  return stages;
}

/**
 * The state to hand ActivityKit when a stage begins.
 *
 * `remainingMs` is for resuming: the on-screen stopwatch can be paused, and
 * picking it up again has to put the real remainder on the Lock Screen rather
 * than a fresh two minutes.
 */
export function stateFor(
  sequence: Stage[],
  stage: Stage,
  startedAt: number,
  remainingMs?: number,
): ActivityState | null {
  const index = sequence.indexOf(stage);
  if (index === -1) return null;

  const spec = STAGES[stage];
  const duration = remainingMs != null
    ? Math.max(0, Math.round(remainingMs))
    : spec.seconds * 1000;
  return {
    stage,
    label: spec.label,
    detail: spec.detail,
    startedAt,
    endsAt: startedAt + duration,
    step: index + 1,
    stepCount: sequence.length,
    nextStage: sequence[index + 1] ?? null,
  };
}

export function startActivity(
  options?: {letBy?: boolean; stabilise?: boolean; now?: number; remainingMs?: number},
): {sequence: Stage[]; state: ActivityState} {
  const sequence = sequenceFor(options);
  const state = stateFor(
    sequence, sequence[0], options?.now ?? Date.now(), options?.remainingMs,
  )!;
  return {sequence, state};
}

/**
 * Move on, or finish.
 *
 * Returns null when the sequence is done, which is the caller's cue to end the
 * activity. Deliberately takes the time the next stage actually starts rather
 * than assuming it follows immediately: between the let-by and stabilising the
 * engineer has to raise the pressure, and that takes as long as it takes.
 */
export function advance(
  sequence: Stage[],
  current: Stage,
  startedAt: number,
): ActivityState | null {
  const index = sequence.indexOf(current);
  if (index === -1) return null;
  const next = sequence[index + 1];
  return next ? stateFor(sequence, next, startedAt) : null;
}

/** Seconds left, floored at zero. For the app's own UI; iOS does its own. */
export function secondsRemaining(state: ActivityState, now: number): number {
  return Math.max(0, Math.ceil((state.endsAt - now) / 1000));
}

export function isComplete(state: ActivityState, now: number): boolean {
  return now >= state.endsAt;
}

/** "1:24". The app mirrors what the Island shows. */
export function formatRemaining(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/**
 * What the activity says when it finishes.
 *
 * States the fact and stops. It does not tell an engineer to read their gauge,
 * which is both obvious and faintly insulting, and it does not offer a verdict
 * — the activity times the test, it does not assess it.
 */
export function completionText(stage: Stage): string {
  return stage === 'test' ? 'Two minutes up' : `${STAGES[stage].label} done`;
}
