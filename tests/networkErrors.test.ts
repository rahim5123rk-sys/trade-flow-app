import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeError,
  describeLoadFailure,
  isNetworkError,
} from '../src/utils/networkErrors';

// ─── Recognising lost signal ───────────────────────────────────────

test('recognises the React Native fetch failure', () => {
  assert.equal(isNetworkError(new Error('Network request failed')), true);
});

test('recognises the iOS and browser wordings', () => {
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkError(new Error('Load failed')), true);
  assert.equal(
    isNetworkError(new Error('The Internet connection appears to be offline.')),
    true,
  );
});

test('recognises timeouts and aborts by error name', () => {
  const timeout = new Error('TPI connect timed out after 15000ms');
  timeout.name = 'TimeoutError';
  assert.equal(isNetworkError(timeout), true);

  const aborted = new Error('aborted');
  aborted.name = 'AbortError';
  assert.equal(isNetworkError(aborted), true);
});

test('recognises socket-level failures', () => {
  assert.equal(isNetworkError(new Error('ECONNREFUSED 127.0.0.1:443')), true);
  assert.equal(isNetworkError(new Error('socket hang up')), true);
});

test('accepts a bare string', () => {
  assert.equal(isNetworkError('Network request failed'), true);
});

// ─── Not mistaking real failures for lost signal ───────────────────

test('a Postgres error is a real failure even when it mentions a timeout', () => {
  // The crucial case: this came back FROM the server, so retrying the WiFi
  // will not help and the real message must not be swallowed.
  assert.equal(
    isNetworkError({code: '57014', message: 'canceling statement due to statement timeout'}),
    false,
  );
});

test('a unique-violation is a real failure', () => {
  assert.equal(
    isNetworkError({code: '23505', message: 'duplicate key value violates unique constraint'}),
    false,
  );
});

test('an HTTP error response is a real failure', () => {
  assert.equal(isNetworkError({status: 403, message: 'Forbidden'}), false);
  assert.equal(isNetworkError({status: 500, message: 'Internal Server Error'}), false);
});

test('a plain validation message is a real failure', () => {
  assert.equal(isNetworkError(new Error('Add at least one item with a description.')), false);
});

test('null, undefined and empty are not network errors', () => {
  assert.equal(isNetworkError(null), false);
  assert.equal(isNetworkError(undefined), false);
  assert.equal(isNetworkError(''), false);
  assert.equal(isNetworkError({}), false);
});

// ─── What the user is told ─────────────────────────────────────────

test('a connection failure names the problem and offers Offline Mode', () => {
  const notice = describeError(new Error('Network request failed'), 'save this invoice');
  assert.equal(notice.title, 'No connection');
  assert.match(notice.message, /couldn't reach the server/);
  assert.match(notice.message, /save this invoice/);
  assert.match(notice.message, /WiFi or mobile signal/);
  assert.equal(notice.suggestOffline, true);
});

test('a real failure keeps its own message and does not suggest Offline Mode', () => {
  const notice = describeError(new Error('A customer with that name already exists.'), 'save');
  assert.equal(notice.title, 'Something went wrong');
  assert.equal(notice.message, 'A customer with that name already exists.');
  assert.equal(notice.suggestOffline, false);
});

test('an error with no message still produces a useful dialog', () => {
  // This is what used to render as an empty alert body.
  const notice = describeError(new Error(''), 'open that PDF');
  assert.match(notice.message, /couldn't open that PDF/);
  assert.notEqual(notice.message.trim(), '');
});

test('a thrown non-error still produces a useful dialog', () => {
  const notice = describeError({unexpected: true}, 'load your jobs');
  assert.match(notice.message, /couldn't load your jobs/);
});

test('list load failures distinguish no-signal from a genuine error', () => {
  assert.match(
    describeLoadFailure(new Error('Network request failed'), 'your certificates'),
    /no connection/,
  );
  assert.match(
    describeLoadFailure({code: '42501', message: 'permission denied'}, 'your certificates'),
    /Couldn't load your certificates/,
  );
});
