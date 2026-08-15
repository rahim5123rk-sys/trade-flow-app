// POST /admin-list-companies
//   Body: { search?, page?, page_size? }
// Service-role list of all companies + member counts (bypasses RLS).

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

  let body: { search?: string; page?: number; page_size?: number };
  try { body = await req.json(); } catch { body = {}; }

  const pageSize = Math.min(Math.max(body.page_size ?? 50, 1), 200);
  const page = Math.max(body.page ?? 0, 0);
  const from = page * pageSize;
  const to = from + pageSize - 1;

  let cq = supabase
    .from('companies')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);

  const search = (body.search ?? '').trim();
  if (search) cq = cq.ilike('name', `%${search}%`);

  const { data: companies, count, error } = await cq;
  if (error) return json({ error: error.message }, 500);

  const ids = (companies ?? []).map(c => c.id);

  // Pull all member profiles for these companies in one query, group client-side.
  const memberMap: Record<string, { admins: number; workers: number; pro: number; total: number }> = {};
  if (ids.length > 0) {
    const { data: members, error: memErr } = await supabase
      .from('profiles')
      .select('company_id,role,subscription_tier,admin_override')
      .in('company_id', ids);
    if (memErr) return json({ error: memErr.message }, 500);

    for (const id of ids) {
      memberMap[id] = { admins: 0, workers: 0, pro: 0, total: 0 };
    }
    for (const m of members ?? []) {
      const bucket = memberMap[m.company_id];
      if (!bucket) continue;
      bucket.total += 1;
      if (m.role === 'admin') bucket.admins += 1;
      if (m.role === 'worker') bucket.workers += 1;
      if (m.subscription_tier === 'pro' || m.admin_override) bucket.pro += 1;
    }
  }

  const rows = (companies ?? []).map(c => ({
    ...c,
    member_counts: memberMap[c.id] ?? { admins: 0, workers: 0, pro: 0, total: 0 },
  }));

  return json({ rows, count: count ?? 0 });
});
