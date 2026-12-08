// supabase/functions/admin-delete-account/index.ts
// Irreversible erasure of a user, and their company's data when they are its
// admin. Calls public.admin_delete_user_account, which is service-role only.
//
// Two guards beyond the usual requireAdmin, because this cannot be undone:
//
//  1. The caller must send `confirm_email` matching the target's actual email.
//     A user id alone is too easy to get wrong — ids are opaque, adjacent in
//     lists, and copy-pasted. An email is something you can read back and
//     check against the person you meant.
//  2. An admin cannot delete themselves through this endpoint. Doing so would
//     revoke the very access needed to undo a mistake, and self-deletion
//     already exists in the app.
//
// A dry_run mode reports exactly what would go, so the consequence can be read
// before it happens.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/admin-cors.ts';
import { requireAdmin } from '../_shared/admin-auth.ts';

const admin = createClient(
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

  let callerId: string;
  try {
    callerId = await requireAdmin(req);
  } catch (resp) {
    return resp instanceof Response ? resp : json({ error: 'Unauthorized' }, 401);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON body' }, 400); }

  const targetUserId = String(body.target_user_id ?? '').trim();
  const confirmEmail = String(body.confirm_email ?? '').trim().toLowerCase();
  const dryRun = body.dry_run === true;

  if (!targetUserId) return json({ error: 'target_user_id is required' }, 400);

  if (targetUserId === callerId) {
    return json({
      error: 'You cannot delete your own account from here. That would remove the access needed to undo a mistake.',
    }, 400);
  }

  // Resolve the target before anything else, so the confirmation is checked
  // against the real record rather than what the caller believes it to be.
  const { data: authUser, error: authErr } = await admin.auth.admin.getUserById(targetUserId);
  if (authErr || !authUser?.user) {
    return json({ error: 'No such user' }, 404);
  }
  const actualEmail = (authUser.user.email ?? '').toLowerCase();

  const { data: profile } = await admin
    .from('profiles')
    .select('id, display_name, role, company_id, subscription_tier')
    .eq('id', targetUserId)
    .maybeSingle();

  // What will go, counted before deciding — this is both the dry-run answer
  // and the figure shown in the confirmation.
  const companyId = profile?.company_id ?? null;
  const isCompanyAdmin = profile?.role === 'admin' && !!companyId;

  const countFor = async (table: string, column: string, value: string) => {
    const { count } = await admin.from(table).select('*', { count: 'exact', head: true }).eq(column, value);
    return count ?? 0;
  };

  const impact: Record<string, number> = {};
  if (isCompanyAdmin && companyId) {
    for (const table of ['documents', 'jobs', 'customers', 'site_addresses', 'profiles']) {
      try { impact[table] = await countFor(table, 'company_id', companyId); } catch { /* table absent */ }
    }
  }

  const summary = {
    user_id: targetUserId,
    email: authUser.user.email,
    name: profile?.display_name ?? null,
    role: profile?.role ?? null,
    company_id: companyId,
    deletes_whole_company: isCompanyAdmin,
    impact,
  };

  if (dryRun) return json({ ok: true, dry_run: true, summary });

  if (!confirmEmail || confirmEmail !== actualEmail) {
    return json({
      error: 'confirm_email does not match this account. Deletion refused.',
      expected_hint: actualEmail ? `${actualEmail.slice(0, 2)}…@${actualEmail.split('@')[1] ?? ''}` : null,
    }, 400);
  }

  const { data: result, error: rpcErr } = await admin
    .rpc('admin_delete_user_account', { p_user_id: targetUserId });

  if (rpcErr) {
    console.error('[admin-delete-account] rpc failed', { targetUserId, error: rpcErr.message });
    return json({ error: `Deletion failed: ${rpcErr.message}` }, 500);
  }

  // Deliberate server-side record. The rows are gone and cannot be consulted
  // later, so the log is the only evidence of who removed what and when.
  console.log('[admin-delete-account] deleted', JSON.stringify({
    by: callerId, summary, result, at: new Date().toISOString(),
  }));

  return json({ ok: true, summary, result });
});
