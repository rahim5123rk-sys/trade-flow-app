// POST /admin-list-profiles
//   Body: { search?, tier?, role?, override?, page?, page_size? }
// Service-role list of all profiles across all companies (bypasses RLS).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { requireAdmin } from '../_shared/admin-auth.ts';
import { corsHeadersFor } from '../_shared/admin-cors.ts';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try { await requireAdmin(req); }
  catch (resp) { return resp instanceof Response ? resp : json({ error: 'Unauthorized' }, 401); }

  let body: {
    search?: string;
    tier?: string;
    role?: string;
    override?: string;
    page?: number;
    page_size?: number;
  };
  try { body = await req.json(); } catch { body = {}; }

  const pageSize = Math.min(Math.max(body.page_size ?? 50, 1), 200);
  const page = Math.max(body.page ?? 0, 0);
  const from = page * pageSize;
  const to = from + pageSize - 1;

  let q = supabase
    .from('profiles')
    .select('id,email,display_name,role,subscription_tier,admin_override,created_at,company:companies(name)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);

  const search = (body.search ?? '').trim();
  if (search) q = q.or(`email.ilike.%${search}%,display_name.ilike.%${search}%`);
  if (body.tier && body.tier !== 'all') q = q.eq('subscription_tier', body.tier);
  if (body.role && body.role !== 'all') q = q.eq('role', body.role);
  if (body.override === 'yes') q = q.eq('admin_override', true);
  if (body.override === 'no') q = q.eq('admin_override', false);

  const { data, count, error } = await q;
  if (error) return json({ error: error.message }, 500);

  return json({ rows: data ?? [], count: count ?? 0 });
});
