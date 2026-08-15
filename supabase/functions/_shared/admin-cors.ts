// Builds CORS headers that echo the request origin if it matches an allowlist.
// Allowed: https://admin.gaspilotapp.com, *.gaspilot-admin.pages.dev,
// gaspilot-admin.pages.dev, plus anything in ADMIN_DASHBOARD_ORIGINS (CSV).

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (origin === 'https://admin.gaspilotapp.com') return true;
  if (origin === 'https://gaspilot-admin.pages.dev') return true;
  if (/^https:\/\/[a-z0-9-]+\.gaspilot-admin\.pages\.dev$/.test(origin)) return true;
  const extra = (Deno.env.get('ADMIN_DASHBOARD_ORIGINS') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (extra.includes(origin)) return true;
  return false;
}

export function corsHeadersFor(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = isAllowedOrigin(origin) ? origin : 'https://admin.gaspilotapp.com';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
