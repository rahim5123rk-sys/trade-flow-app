// POST /admin-get-account
//   Body: { target_user_id: uuid }
// Returns full profile + company + stats + auth fields (service role, bypasses RLS).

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

  let body: { target_user_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!body.target_user_id) return json({ error: 'target_user_id required' }, 400);

  const [profileResp, authResp, docResp, jobResp] = await Promise.all([
    supabase.from('profiles').select('*, company:companies(*)').eq('id', body.target_user_id).maybeSingle(),
    supabase.auth.admin.getUserById(body.target_user_id),
    supabase.from('documents').select('id', { count: 'exact', head: true }).eq('user_id', body.target_user_id),
    supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('user_id', body.target_user_id),
  ]);

  if (profileResp.error) return json({ error: profileResp.error.message }, 500);
  if (!profileResp.data) return json({ error: 'profile not found' }, 404);

  return json({
    profile: profileResp.data,
    company: profileResp.data.company ?? null,
    stats: {
      documents: docResp.count ?? 0,
      jobs: jobResp.count ?? 0,
    },
    last_sign_in_at: authResp.data?.user?.last_sign_in_at ?? null,
    email: authResp.data?.user?.email ?? null,
  });
});
