/**
 * Telling a connection problem apart from a real failure.
 *
 * Every failed call used to surface as `Alert.alert('Error', e.message)`, and
 * when the phone had no signal that message was whatever fetch threw —
 * "Network request failed", "Load failed", or an empty string. Engineers on a
 * roof with one bar got a blank error dialog and assumed the app was broken,
 * when the fix was simply to wait for signal or turn on Offline Mode.
 *
 * NetInfo is deliberately not used here. It is a native module, and adding one
 * would mean a new App Store build rather than an over-the-air update. Every
 * network failure we care about is already identifiable from the error itself.
 */

/** Signatures that mean "the request never reached the server". */
const NETWORK_MESSAGE_PATTERNS = [
  'network request failed',
  'failed to fetch',
  'load failed',
  'network error',
  'connection appears to be offline',
  'the internet connection appears to be offline',
  'could not connect to the server',
  'software caused connection abort',
  'unable to resolve host',
  'timed out',
  'timeout',
  'econnrefused',
  'econnreset',
  'enotfound',
  'etimedout',
  'socket hang up',
];

const NETWORK_ERROR_NAMES = ['TypeError', 'AbortError', 'TimeoutError', 'NetworkError'];

function messageOf(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error.toLowerCase();
  if (error instanceof Error) return (error.message || '').toLowerCase();
  if (typeof error === 'object') {
    const candidate = error as {message?: unknown; error_description?: unknown};
    const raw = candidate.message ?? candidate.error_description;
    if (typeof raw === 'string') return raw.toLowerCase();
  }
  return '';
}

/**
 * True when a failure is a connectivity problem rather than a rejected
 * request.
 *
 * A Supabase/PostgREST error carrying a `code` came back *from* the server, so
 * it is a real failure however it is worded — checked before the message
 * patterns so a constraint violation mentioning "timeout" is not mistaken for
 * lost signal.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;

  if (typeof error === 'object') {
    const candidate = error as {code?: unknown; status?: unknown; name?: unknown};

    // Reached the server and was refused: a real error, not connectivity.
    if (typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return false;
    }
    if (typeof candidate.status === 'number' && candidate.status >= 400) {
      return false;
    }
    if (typeof candidate.name === 'string' && NETWORK_ERROR_NAMES.includes(candidate.name)) {
      return true;
    }
  }

  const message = messageOf(error);
  if (!message) return false;
  return NETWORK_MESSAGE_PATTERNS.some((pattern) => message.includes(pattern));
}

export interface ErrorNotice {
  title: string;
  message: string;
  /** True when Offline Mode is worth suggesting. */
  suggestOffline: boolean;
}

/**
 * Turn any thrown value into something worth showing an engineer.
 *
 * `action` describes what was being attempted, lower case and without a
 * trailing full stop — "save this invoice", "load your documents".
 */
export function describeError(error: unknown, action: string): ErrorNotice {
  if (isNetworkError(error)) {
    return {
      title: 'No connection',
      message:
        `GasPilot couldn't reach the server, so it can't ${action} right now. `
        + 'Check your WiFi or mobile signal and try again.',
      suggestOffline: true,
    };
  }

  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return {
    title: 'Something went wrong',
    message: raw?.trim()
      ? raw
      // Never show an empty dialog: an error with no message is still worth
      // naming the attempted action for.
      : `GasPilot couldn't ${action}. Please try again.`,
    suggestOffline: false,
  };
}

/**
 * Message for an empty list that failed to load, rather than one that is
 * genuinely empty. Keeps "no documents yet" from being shown when the real
 * problem is that the request never left the phone.
 */
export function describeLoadFailure(error: unknown, subject: string): string {
  if (isNetworkError(error)) {
    return `Can't load ${subject} — no connection. Check your WiFi or mobile signal and pull down to retry.`;
  }
  return `Couldn't load ${subject}. Pull down to retry.`;
}
