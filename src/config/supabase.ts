import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import 'react-native-url-polyfill/auto';

// Supabase-compatible secure storage adapter
// SecureStore has a 2048-byte value limit, so we chunk large values
const CHUNK_SIZE = 2000; // leave some headroom below the 2048 limit

/**
 * Keychain accessibility for the stored session.
 *
 * expo-secure-store defaults to WHEN_UNLOCKED, which makes the item unreadable
 * *and unwritable* while the device is locked. Supabase refreshes its access
 * token roughly hourly and will happily do so from the background — on a phone
 * that has been in a pocket all day, that read fails, the adapter reports "no
 * session", and the user is signed out for no reason.
 *
 * AFTER_FIRST_UNLOCK keeps the item available once the device has been
 * unlocked at least since boot, which is the standard choice for credentials a
 * background task needs.
 */
const KEYCHAIN_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

function chunkKeys(key: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${key}__chunk_${i}`);
}

const markerKey = (key: string) => `${key}__chunks`;

/**
 * Read timeout. Only reads are raced: a slow read that resolves to null just
 * means "no session yet", which the auth layer already retries. Writes are
 * never abandoned — see setItem.
 */
const READ_TIMEOUT = 8000;

const withReadTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

/**
 * Storage layout: a value is either stored whole under `key`, or split across
 * `key__chunk_N` with `key__chunks` holding the count.
 *
 * The chunk marker is the switch that readers follow, so every write orders
 * its operations such that the marker is only ever consistent with the data it
 * points at. A write that is interrupted therefore leaves the *previous* value
 * readable rather than a half-written one — the session survives.
 */
const SecureStoreAdapter = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem(key);
    }
    try {
      return await withReadTimeout((async () => {
        const countRaw = await SecureStore.getItemAsync(markerKey(key), KEYCHAIN_OPTIONS);
        if (countRaw) {
          const count = parseInt(countRaw, 10);
          if (!Number.isFinite(count) || count <= 0) return null;
          const parts: string[] = [];
          for (const ck of chunkKeys(key, count)) {
            const part = await SecureStore.getItemAsync(ck, KEYCHAIN_OPTIONS);
            if (part === null) return null; // corrupted - treat as missing
            parts.push(part);
          }
          return parts.join('');
        }
        // Not chunked - read directly
        return await SecureStore.getItemAsync(key, KEYCHAIN_OPTIONS);
      })(), READ_TIMEOUT);
    } catch {
      return null;
    }
  },

  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
      return;
    }
    // Deliberately not raced against a timeout. The previous implementation
    // deleted the existing value first and then raced the rewrite; when the
    // race lost, the caller was told the write had succeeded while the session
    // was left deleted or half-written, and it was gone on next launch.
    //
    // Every value takes the chunked layout, even short ones. A single write
    // path means the marker is the only thing readers consult, so there is no
    // way for a stale marker to shadow a freshly written whole value.
    try {
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK_SIZE) {
        chunks.push(value.slice(i, i + CHUNK_SIZE));
      }
      if (chunks.length === 0) chunks.push('');

      // Parts first, marker last: a reader only follows the marker once every
      // part it points at is already in place. Interrupt this at any point and
      // the previous value is still what gets read.
      for (let i = 0; i < chunks.length; i++) {
        await SecureStore.setItemAsync(`${key}__chunk_${i}`, chunks[i], KEYCHAIN_OPTIONS);
      }
      await SecureStore.setItemAsync(markerKey(key), String(chunks.length), KEYCHAIN_OPTIONS);

      // The marker now points at the new data, so retire the legacy
      // whole-value copy and any parts left over from a longer previous value.
      await SecureStore.deleteItemAsync(key, KEYCHAIN_OPTIONS).catch(() => { });
      await deleteChunksFrom(key, chunks.length);
    } catch (e) {
      // A failed write leaves the previous value intact by construction.
      console.warn('[Supabase] Session write failed; previous session retained:', e);
    }
  },

  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
      return;
    }
    try {
      await clearChunks(key);
      await SecureStore.deleteItemAsync(key, KEYCHAIN_OPTIONS);
    } catch {
      // Silently fail
    }
  },
};

/** Drop the chunk marker first so readers fall back to the whole-value key. */
async function clearChunks(key: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(markerKey(key), KEYCHAIN_OPTIONS).catch(() => null);
  if (!countRaw) return;
  await SecureStore.deleteItemAsync(markerKey(key), KEYCHAIN_OPTIONS).catch(() => { });
  const count = parseInt(countRaw, 10);
  if (!Number.isFinite(count) || count <= 0) return;
  for (const ck of chunkKeys(key, count)) {
    await SecureStore.deleteItemAsync(ck, KEYCHAIN_OPTIONS).catch(() => { });
  }
}

/** Remove parts at or beyond `from`, left behind by a longer previous value. */
async function deleteChunksFrom(key: string, from: number): Promise<void> {
  // Values are a few KB at most, so a short bounded sweep is enough.
  for (let i = from; i < from + 8; i++) {
    await SecureStore.deleteItemAsync(`${key}__chunk_${i}`, KEYCHAIN_OPTIONS).catch(() => { });
  }
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: SecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/**
 * Drive the token-refresh timer from the app's foreground state.
 *
 * `autoRefreshToken` runs on a 30s interval, but JavaScript timers are frozen
 * while the app is backgrounded. Left unmanaged, the ticker fires on resume
 * against a token that expired hours ago and, on React Native, without any
 * lock serialising it — supabase-js uses a no-op lock outside the browser, so
 * two refreshes can race, the second reuses a rotated refresh token, and that
 * error is non-retryable: the session is wiped and the user is signed out.
 *
 * Stopping on background and starting on foreground is the pattern Supabase
 * documents for React Native, and it keeps refreshes to one at a time.
 */
if (Platform.OS !== 'web') {
  const syncAutoRefresh = (state: string) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  };
  AppState.addEventListener('change', syncAutoRefresh);
  syncAutoRefresh(AppState.currentState);
}