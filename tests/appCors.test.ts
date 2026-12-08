import test from 'node:test';
import assert from 'node:assert/strict';
import { appCorsHeadersFor } from '../supabase/functions/_shared/app-cors.ts';

/**
 * The second CORS fault of the same family, so it gets a test.
 *
 * send-email set Access-Control-Allow-Origin to
 * `Deno.env.get('SUPABASE_URL') || '*'`. That reads as "the project URL, or
 * everything" but SUPABASE_URL is always set in a deployed function, so the
 * fallback was dead and the header was permanently an origin no browser ever
 * sends. Native clients skip the preflight entirely, so nothing noticed until
 * the website tried to email an invoice and supabase-js reported "Failed to
 * send a request to the Edge Function" — which is what it says when the
 * request never left the browser at all.
 *
 * admin-stats had the same shape earlier in a different form. Hence a test on
 * the shared helper rather than a careful read of each function.
 */
function headersFor(origin: string | null) {
  const headers = new Headers();
  if (origin !== null) headers.set('Origin', origin);
  return appCorsHeadersFor(new Request('https://example.test', { headers }));
}

test('the site’s own origins are echoed back', () => {
  for (const origin of [
    'https://gaspilotapp.com',
    'https://www.gaspilotapp.com',
  ]) {
    assert.equal(headersFor(origin)['Access-Control-Allow-Origin'], origin);
  }
});

test('the worker preview hostname is allowed', () => {
  const origin = 'https://gascertpal.rahim-5123-rk.workers.dev';
  assert.equal(headersFor(origin)['Access-Control-Allow-Origin'], origin);
});

test('local development is allowed', () => {
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:4173']) {
    assert.equal(headersFor(origin)['Access-Control-Allow-Origin'], origin);
  }
});

test('an unknown origin is never echoed', () => {
  for (const origin of [
    'https://evil.example.com',
    'https://gaspilotapp.com.evil.example.com',
    'http://gaspilotapp.com',
  ]) {
    assert.notEqual(headersFor(origin)['Access-Control-Allow-Origin'], origin);
  }
});

test('the allowed origin is never the Supabase project url', () => {
  // The exact bug: a header pointing at the API itself blocks every browser.
  const value = headersFor('https://gaspilotapp.com')['Access-Control-Allow-Origin'];
  assert.ok(!value.includes('supabase.co'), `allow-origin was ${value}`);
});

test('a request with no Origin still gets a usable header', () => {
  // The native app sends none and does not enforce CORS; the response must
  // still be well-formed rather than carrying an empty header.
  const value = headersFor(null)['Access-Control-Allow-Origin'];
  assert.equal(value, 'https://gaspilotapp.com');
});

test('Vary: Origin is set so a cache cannot cross origins', () => {
  assert.equal(headersFor('https://gaspilotapp.com')['Vary'], 'Origin');
});

test('the preflight advertises the headers supabase-js sends', () => {
  const allowed = headersFor('https://gaspilotapp.com')['Access-Control-Allow-Headers'];
  for (const header of ['authorization', 'content-type', 'apikey', 'x-client-info']) {
    assert.ok(allowed.includes(header), `preflight does not allow ${header}`);
  }
});
