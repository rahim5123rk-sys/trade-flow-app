// "Soft pre-prompt" review flow. We never invoke Apple's native review prompt
// directly — instead we ask the user "Enjoying GasPilot?" first, and only
// trigger the native prompt for people who say yes. Result: higher-quality
// reviews and fewer one-star drive-bys.
//
// Compliance: this flow does NOT condition the gift / Pro extension on a
// review — the gift is granted independently (see milestoneGift.ts).
// App Store Review 5.6.1 prohibits incentivized reviews.
//
// Timing:
//   - Never on first launch (let the user actually use the app first).
//   - Only after they've completed at least N certificates (positive moment).
//   - Cooldown of COOLDOWN_DAYS between asks.
//   - Stop asking entirely after MAX_ASKS or after they say "no thanks".

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const STORAGE_KEY = '@review_prompt_state_v1';
const MIN_CERTS_BEFORE_FIRST_ASK = 3;
const COOLDOWN_DAYS = 60;
const MAX_ASKS = 3;

type State = {
  lastAskedAt: number | null;  // epoch ms
  askCount: number;
  declined: boolean;           // user said "no thanks" → don't ask again
  completed: boolean;          // user said "yes" → native prompt fired; we're done
};

const DEFAULT_STATE: State = {
  lastAskedAt: null,
  askCount: 0,
  declined: false,
  completed: false,
};

async function readState(): Promise<State> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    return { ...DEFAULT_STATE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_STATE;
  }
}

async function writeState(state: State): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* best-effort */
  }
}

/**
 * Should we show the "Enjoying GasPilot?" pre-prompt right now?
 * `certCount` is the user's lifetime CP12 count.
 */
export async function shouldShowReviewPreprompt(certCount: number): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (certCount < MIN_CERTS_BEFORE_FIRST_ASK) return false;
  const state = await readState();
  if (state.completed || state.declined) return false;
  if (state.askCount >= MAX_ASKS) return false;
  if (state.lastAskedAt) {
    const sinceLast = Date.now() - state.lastAskedAt;
    if (sinceLast < COOLDOWN_DAYS * 86_400_000) return false;
  }
  return true;
}

/** Mark that we just showed the pre-prompt (so cooldown / MAX_ASKS applies). */
export async function markPrepromptShown(): Promise<void> {
  const state = await readState();
  await writeState({
    ...state,
    lastAskedAt: Date.now(),
    askCount: state.askCount + 1,
  });
}

/** User tapped "Yes" → fire Apple's native SKStoreReviewController prompt. */
export async function triggerNativeReviewPrompt(): Promise<void> {
  try {
    // Lazy require so the JS bundle doesn't crash on older binaries that
    // were shipped before expo-store-review was added.
    const StoreReview = require('expo-store-review');
    if (StoreReview?.isAvailableAsync && (await StoreReview.isAvailableAsync())) {
      await StoreReview.requestReview();
    }
    const state = await readState();
    await writeState({ ...state, completed: true });
  } catch {
    /* native module missing on old binary → silent no-op */
  }
}

/** User tapped "Not really" / "No thanks" — never ask again. */
export async function markReviewDeclined(): Promise<void> {
  const state = await readState();
  await writeState({ ...state, declined: true });
}
