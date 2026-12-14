import {requireOptionalNativeModule} from 'expo-modules-core';

import {buildWidgetSnapshot, type SnapshotJob} from '../../src/widgets/snapshot';
import {
  advance as advanceStage,
  completionText,
  startActivity,
  type ActivityState,
  type Stage,
} from '../../src/widgets/tightnessActivity';

/**
 * The bridge to the widget extension.
 *
 * Optional on purpose. The module only exists on iOS, and only in a build that
 * includes the widget target — so on Android, in Expo Go, and in any build
 * made before the widgets shipped, this resolves to null and every call here
 * becomes a no-op. Widgets are a nicety; nothing in the app should fail
 * because one could not be updated.
 */
const native = requireOptionalNativeModule<{
  setSnapshot(key: string, value: string, reload: boolean): boolean;
  clearSnapshot(key: string): boolean;
  startTightnessActivity(
    stage: string, label: string, detail: string,
    startedAt: number, endsAt: number, step: number, stepCount: number,
  ): Promise<string>;
  updateTightnessActivity(
    id: string, stage: string, label: string, detail: string,
    startedAt: number, endsAt: number, step: number, stepCount: number,
  ): Promise<boolean>;
  completeTightnessActivity(
    id: string, label: string, detail: string, dismissAfter: number,
  ): Promise<boolean>;
  endTightnessActivity(id: string): Promise<boolean>;
  endAllTightnessActivities(): Promise<number>;
}>('WidgetBridge');

export const widgetsAvailable = native !== null;

const SNAPSHOT_KEY = 'widget.snapshot.v1';

/**
 * Hand the widgets the day's jobs.
 *
 * Call it whenever the job list is refreshed. Writing is cheap; redrawing is
 * rate-limited by iOS, so `reload` is false for routine writes and true when
 * something the engineer would notice has changed.
 */
export function publishSnapshot(jobs: SnapshotJob[], reload = true): boolean {
  if (!native) return false;
  try {
    const snapshot = buildWidgetSnapshot(jobs);
    return native.setSnapshot(SNAPSHOT_KEY, JSON.stringify(snapshot), reload);
  } catch {
    // A widget that fails to update shows slightly stale data. That is never
    // worth surfacing to someone mid-job.
    return false;
  }
}

/** On sign-out: the next person to pick up the phone is not this engineer. */
export function clearSnapshot(): boolean {
  if (!native) return false;
  try {
    return native.clearSnapshot(SNAPSHOT_KEY);
  } catch {
    return false;
  }
}

// ─── Tightness test Live Activity ───────────────────────────────

export interface RunningTest {
  id: string;
  sequence: Stage[];
  state: ActivityState;
}

/**
 * Start the timer.
 *
 * Returns null when Live Activities are unavailable or switched off, which the
 * caller should treat as "use the in-app timer" rather than as an error — the
 * on-screen stopwatch still works, it just does not follow them to the Lock
 * Screen.
 */
export async function startTightnessTest(options?: {
  letBy?: boolean;
  stabilise?: boolean;
  now?: number;
  /** For resuming a paused on-screen timer — see `stateFor`. */
  remainingMs?: number;
}): Promise<RunningTest | null> {
  if (!native) return null;
  const {sequence, state} = startActivity(options);
  try {
    const id = await native.startTightnessActivity(
      state.stage, state.label, state.detail,
      state.startedAt, state.endsAt, state.step, state.stepCount,
    );
    return {id, sequence, state};
  } catch {
    return null;
  }
}

/** Move to the next stage, or end the activity when there isn't one. */
export async function advanceTightnessTest(
  running: RunningTest,
  startedAt = Date.now(),
): Promise<RunningTest | null> {
  if (!native) return null;
  const next = advanceStage(running.sequence, running.state.stage, startedAt);
  if (!next) {
    await endTightnessTest(running);
    return null;
  }
  try {
    await native.updateTightnessActivity(
      running.id, next.stage, next.label, next.detail,
      next.startedAt, next.endsAt, next.step, next.stepCount,
    );
    return {...running, state: next};
  } catch {
    return running;
  }
}

/**
 * The test finished.
 *
 * Leaves the result on the Lock Screen for a couple of minutes and lets iOS
 * clear it — the phone is often in a pocket when the two minutes are up, and
 * an activity that vanishes the instant it completes is one the engineer never
 * sees. Distinct from `endTightnessTest`, which is the abandon path.
 */
export async function completeTightnessTest(
  running: RunningTest,
  dismissAfterSeconds = 120,
): Promise<void> {
  if (!native) return;
  try {
    await native.completeTightnessActivity(
      running.id,
      completionText(running.state.stage),
      running.state.stepCount > 1 ? `Step ${running.state.step} of ${running.state.stepCount}` : '',
      dismissAfterSeconds,
    );
  } catch {
    // Fall back to clearing it, so nothing is left ticking.
    await endTightnessTest(running);
  }
}

export async function endTightnessTest(running: RunningTest): Promise<void> {
  if (!native) return;
  try {
    await native.endTightnessActivity(running.id);
  } catch {
    /* Already gone, or dismissed by the engineer. */
  }
}

/** After a crash mid-test, and on sign-out. */
export async function endAllTightnessTests(): Promise<void> {
  if (!native) return;
  try {
    await native.endAllTightnessActivities();
  } catch {
    /* Nothing to end. */
  }
}

export {completionText};
