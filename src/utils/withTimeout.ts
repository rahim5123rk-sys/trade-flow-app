export class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

interface WithAbortTimeoutOptions {
  timeoutMs: number;
  label: string;
}

export async function withAbortTimeout<T>(
  operation: (context: {signal: AbortSignal}) => Promise<T>,
  {timeoutMs, label}: WithAbortTimeoutOptions,
): Promise<T> {
  const controller = new AbortController();
  let didTimeout = false;

  const timeoutId = setTimeout(() => {
    didTimeout = true;
    controller.abort(new TimeoutError(`${label} timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await operation({signal: controller.signal});
  } catch (error) {
    if (didTimeout) {
      throw controller.signal.reason instanceof Error
        ? controller.signal.reason
        : new TimeoutError(`${label} timed out after ${timeoutMs}ms`);
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Race an operation against a timeout and *reject* when the timeout wins.
 *
 * For native calls that cannot be aborted — react-native-ble-plx in
 * particular. withAbortTimeout is no use there: it awaits the operation, so if
 * the native side never settles the promise, aborting the signal changes
 * nothing and withAbortTimeout never settles either. That is exactly how the
 * analyser froze the app — a connect issued while a disconnect was still in
 * flight never resolved or rejected, and the UI sat in 'connecting' forever.
 *
 * This rejects on time regardless of what the underlying call does, so a wedged
 * BLE operation becomes an error the caller can recover from. The operation is
 * left to settle (or not) on its own; its result is discarded.
 */
export function withRaceTimeout<T>(
  operation: () => Promise<T>,
  {timeoutMs, label}: WithAbortTimeoutOptions,
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout>;
  return Promise.race([
    (async () => operation())(),
    new Promise<never>((_resolve, reject) => {
      timeoutId = setTimeout(
        () => reject(new TimeoutError(`${label} timed out after ${timeoutMs}ms`)),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timeoutId)) as Promise<T>;
}

/**
 * Race any promise/thenable against a timeout. If the timeout fires first, returns null.
 * Use for Supabase client queries that don't support AbortController.
 * Wraps thenables (like PostgREST builders) into proper Promises automatically.
 */
export function withQueryTimeout<T>(
  promiseOrThenable: PromiseLike<T>,
  timeoutMs: number = 10000,
): Promise<T | null> {
  // Explicitly wrap in Promise.resolve to handle Supabase's thenable builders
  return Promise.race([
    Promise.resolve(promiseOrThenable),
    new Promise<null>((resolve) => setTimeout(() => {
      console.warn(`[QueryTimeout] Query did not complete within ${timeoutMs}ms`);
      resolve(null);
    }, timeoutMs)),
  ]);
}