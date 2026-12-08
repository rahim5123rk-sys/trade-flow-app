import test from 'node:test';
import assert from 'node:assert/strict';
import {TimeoutError, withRaceTimeout} from '../src/utils/withTimeout';

test('returns the operation result when it finishes in time', async () => {
  const result = await withRaceTimeout(
    async () => 'connected',
    {timeoutMs: 500, label: 'TPI connect'},
  );
  assert.equal(result, 'connected');
});

test('rejects with TimeoutError when the native call never settles', async () => {
  // This is the analyser freeze: react-native-ble-plx returns a promise that
  // neither resolves nor rejects when a connect lands mid-disconnect.
  await assert.rejects(
    () => withRaceTimeout(
      () => new Promise<never>(() => { /* never settles */ }),
      {timeoutMs: 40, label: 'TPI connect'},
    ),
    (err: unknown) => {
      assert.ok(err instanceof TimeoutError);
      assert.match((err as Error).message, /TPI connect timed out after 40ms/);
      return true;
    },
  );
});

test('propagates a real rejection rather than masking it as a timeout', async () => {
  await assert.rejects(
    () => withRaceTimeout(
      async () => { throw new Error('device out of range'); },
      {timeoutMs: 500, label: 'TPI connect'},
    ),
    /device out of range/,
  );
});

test('a synchronous throw inside the operation rejects instead of escaping', async () => {
  await assert.rejects(
    () => withRaceTimeout(
      () => { throw new Error('ble manager destroyed'); },
      {timeoutMs: 500, label: 'TPI connect'},
    ),
    /ble manager destroyed/,
  );
});

test('a slow operation that loses the race still rejects on time', async () => {
  const started = Date.now();
  await assert.rejects(
    () => withRaceTimeout(
      () => new Promise((resolve) => setTimeout(resolve, 5000)),
      {timeoutMs: 50, label: 'TPI discovery'},
    ),
    TimeoutError,
  );
  // Must not wait for the underlying operation.
  assert.ok(Date.now() - started < 1000, 'rejected without awaiting the slow call');
});
