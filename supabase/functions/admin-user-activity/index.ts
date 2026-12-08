// supabase/functions/admin-user-activity/index.ts
// What one account has actually created.
//
// The account detail page could show subscription state but nothing about use,
// so there was no way to tell an engineer running their business on the app
// from someone who signed up and never returned — which is exactly what you
// want to know before granting Pro or deleting anything.
//
// Counts are company-scoped where the data is (documents, jobs and customers
// belong to a company, not a person), and that is labelled in the response so
// a worker's figures are not mistaken for their own output.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/admin-cors.ts';
import { requireAdmin } from '../_shared/admin-auth.ts';
import { bucketSeries, countByField } from '../_shared/admin-stats-buckets.ts';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const RECENT_LIMIT = 20;
const TREND_DAYS = 84;

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    await requireAdmin(req);
  } catch (resp) {
    return resp instanceof Response ? resp : json({ error: 'Unauthorized' }, 401);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { body = {}; }
  const targetUserId = String(body.target_user_id ?? '').trim();
  if (!targetUserId) return json({ error: 'target_user_id is required' }, 400);

  try {
    const { data: profile, error: pErr } = await admin
      .from('profiles')
      .select('id, full_name, email, role, company_id, created_at')
      .eq('id', targetUserId)
      .maybeSingle();
    if (pErr) throw new Error(pErr.message);
    if (!profile) return json({ error: 'No profile for that user' }, 404);

    const companyId = profile.company_id;
    const since = new Date(Date.now() - TREND_DAYS * 86_400_000).toISOString();

    const countBy = async (table: string, column: string, value: string | null) => {
      if (!value) return 0;
      const { count, error } = await admin
        .from(table).select('*', { count: 'exact', head: true }).eq(column, value);
      if (error) return 0;
      return count ?? 0;
    };

    // Authored by this person where a user column exists, alongside the
    // company totals — the difference between the two is the useful part.
    const [
      docsByUser, docsByCompany, jobsByCompany, customersByCompany,
    ] = await Promise.all([
      countBy('documents', 'user_id', targetUserId),
      countBy('documents', 'company_id', companyId),
      countBy('jobs', 'company_id', companyId),
      countBy('customers', 'company_id', companyId),
    ]);

    const [{ data: recentDocs }, { data: trendRows }, { data: typeRows }] = await Promise.all([
      admin.from('documents')
        .select('id, type, reference, status, total, created_at, updated_at, customer_snapshot')
        .eq('company_id', companyId ?? '')
        .order('created_at', { ascending: false })
        .limit(RECENT_LIMIT),
      admin.from('documents')
        .select('created_at')
        .eq('company_id', companyId ?? '')
        .gte('created_at', since),
      admin.from('documents')
        .select('type')
        .eq('company_id', companyId ?? ''),
    ]);

    // Only the customer's display name is carried through, not their contact
    // details — enough to recognise a document without copying personal data
    // into an admin tool that does not need it.
    const recent = (recentDocs ?? []).map((d: any) => ({
      id: d.id,
      type: d.type,
      reference: d.reference,
      status: d.status,
      total: d.total,
      created_at: d.created_at,
      updated_at: d.updated_at,
      customer_name: d.customer_snapshot?.name ?? null,
    }));

    return json({
      profile: {
        id: profile.id,
        name: profile.full_name,
        email: profile.email,
        role: profile.role,
        company_id: companyId,
        joined: profile.created_at,
      },
      totals: {
        documents_authored: docsByUser,
        documents_company: docsByCompany,
        jobs_company: jobsByCompany,
        customers_company: customersByCompany,
      },
      // Said plainly so the figures are not over-read.
      scopeNote: profile.role === 'worker'
        ? 'Jobs and customers are company-wide; this worker is one of several contributors.'
        : 'Company totals. This person is the company admin.',
      documentsByType: countByField(typeRows as any[], 'type'),
      documentsTrend: bucketSeries((trendRows ?? []) as any, TREND_DAYS),
      recent,
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Failed to load activity' }, 500);
  }
});
