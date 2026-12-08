// CORS for functions the customer-facing web app calls from a browser.
//
// The admin dashboard has its own allowlist in admin-cors.ts; this is the
// equivalent for gaspilotapp.com, including the portal at /app.
//
// Why this exists: send-email set
//   'Access-Control-Allow-Origin': Deno.env.get('SUPABASE_URL') || '*'
// which looks like a sensible fallback and never is. SUPABASE_URL is always
// present in a deployed function, so the header was always the Supabase
// project URL — an origin no browser ever requests from. The native app does
// not perform a preflight, so the fault was invisible until the portal tried
// to send an invoice and got "Failed to send a request to the Edge Function",
// which is what supabase-js reports when the request never left the browser.
//
// Echo the caller's origin when it is one of ours, and always send Vary:
// Origin so a cache cannot hand one site's response to another.

declare const Deno: { env: { get(key: string): string | undefined } } | undefined;

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === 'https://gaspilotapp.com') return true;
  if (origin === 'https://www.gaspilotapp.com') return true;
  // The Worker's own hostname, used for previews before DNS is pointed.
  if (/^https:\/\/[a-z0-9-]+\.workers\.dev$/.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(origin)) return true;
  // Local development.
  if (/^http:\/\/localhost(:\d+)?$/.test(origin)) return true;
  if (/^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) return true;

  // Guarded so this module can be exercised outside the Deno runtime; the
  // allowlist above is the part worth testing and it needs no environment.
  const configured = typeof Deno === 'undefined'
    ? ''
    : (Deno.env.get('APP_ORIGINS') ?? '');
  const extra = configured.split(',').map(s => s.trim()).filter(Boolean);
  return extra.includes(origin);
}

export function appCorsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  // No Origin header means a native client, which does not enforce CORS at
  // all; the value is then irrelevant, so use the canonical site.
  const allowed = isAllowedOrigin(origin) ? origin : 'https://gaspilotapp.com';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
