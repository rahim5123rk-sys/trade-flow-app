// POST /admin-get-company
//   Body: { company_id: uuid }
// Service-role fetch of company + all member profiles (bypasses RLS).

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

  let body: { company_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (!body.company_id) return json({ error: 'company_id required' }, 400);

  const [companyResp, membersResp] = await Promise.all([
    supabase.from('companies').select('*').eq('id', body.company_id).maybeSingle(),
    supabase.from('profiles')
      .select('id,email,display_name,role,subscription_tier,admin_override,admin_override_expires_at,created_at')
      .eq('company_id', body.company_id)
      .order('role', { ascending: true })
      .order('created_at', { ascending: false }),
  ]);

  if (companyResp.error) return json({ error: companyResp.error.message }, 500);
  if (!companyResp.data) return json({ error: 'company not found' }, 404);
  if (membersResp.error) return json({ error: membersResp.error.message }, 500);

  return json({
    company: companyResp.data,
    members: membersResp.data ?? [],
  });
});
