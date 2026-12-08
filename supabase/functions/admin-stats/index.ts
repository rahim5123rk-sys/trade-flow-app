// supabase/functions/admin-stats/index.ts
// Aggregate figures for the admin dashboard overview.
//
// One call rather than a dozen from the browser: the dashboard needs counts
// across six tables plus two time series, and doing that client-side would mean
// either a dozen round trips or shipping every row to the browser to count it.
//
// Totals use head-only count queries so no rows cross the wire. The time series
// pull a single created_at column, bounded to a window, and bucket by week here.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/admin-cors.ts';
import { requireAdmin } from '../_shared/admin-auth.ts';
import { bucketByWeek, countByField } from '../_shared/admin-stats-buckets.ts';

/** Pricing from the published plans, used to estimate recurring revenue. */
const PRO_MONTHLY_PENCE = 2000;
const PRO_ANNUAL_PENCE = 17999;

/** How far back the trend charts look. */
const TREND_DAYS = 84; // 12 weeks
/** A subscription or trial ending inside this window is worth surfacing. */
const EXPIRING_SOON_DAYS = 14;

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

async function countOf(table: string): Promise<number> {
  const { count, error } = await admin.from(table).select('*', {count: 'exact', head: true});
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

Deno.serve(async (req) => {
  // Per-request: the shared helper echoes the caller's origin only when it is
  // on the allowlist, so the headers cannot be hoisted to module scope.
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

  try {
    const now = new Date();
    const since = new Date(now.getTime() - TREND_DAYS * 86_400_000).toISOString();
    const soon = new Date(now.getTime() + EXPIRING_SOON_DAYS * 86_400_000).toISOString();

    const [companies, profiles, customers, documents, jobs] = await Promise.all([
      countOf('companies'),
      countOf('profiles'),
      countOf('customers'),
      countOf('documents'),
      countOf('jobs'),
    ]);

    // Subscription state. Only the columns needed to classify each profile —
    // this is the one query that reads rows, and it reads no personal data.
    const { data: subRows, error: subErr } = await admin
      .from('profiles')
      .select('role, subscription_tier, subscription_type, subscription_expires_at, trial_ends_at, admin_override, admin_override_expires_at');
    if (subErr) throw new Error(`profiles: ${subErr.message}`);

    const nowMs = now.getTime();
    const live = (value: string | null) => !value || new Date(value).getTime() > nowMs;

    let pro = 0, trialing = 0, starter = 0, override = 0, admins = 0, workers = 0;
    let monthly = 0, annual = 0;

    for (const row of subRows ?? []) {
      if (row.role === 'admin') admins++;
      else if (row.role === 'worker') workers++;

      const paid = row.subscription_tier === 'pro' && live(row.subscription_expires_at);
      const onTrial = !!row.trial_ends_at && new Date(row.trial_ends_at).getTime() > nowMs;
      const granted = row.admin_override === true && live(row.admin_override_expires_at);

      if (granted) override++;

      // Classified by what they are actually paying, so a granted override or
      // an active trial is not counted as revenue.
      if (paid) {
        pro++;
        if (row.subscription_type === 'annual') annual++;
        else if (row.subscription_type === 'monthly') monthly++;
      } else if (onTrial) {
        trialing++;
      } else {
        starter++;
      }
    }

    // Trials and paid periods about to lapse — the actionable list.
    const [{ data: endingTrials }, { data: endingSubs }] = await Promise.all([
      admin.from('profiles')
        .select('id, full_name, email, trial_ends_at')
        .gt('trial_ends_at', now.toISOString())
        .lt('trial_ends_at', soon)
        .order('trial_ends_at', { ascending: true })
        .limit(25),
      admin.from('profiles')
        .select('id, full_name, email, subscription_expires_at, subscription_type')
        .eq('subscription_tier', 'pro')
        .gt('subscription_expires_at', now.toISOString())
        .lt('subscription_expires_at', soon)
        .order('subscription_expires_at', { ascending: true })
        .limit(25),
    ]);

    // Trends. Only created_at, only the window.
    const [{ data: signupRows }, { data: docRows }, { data: typeRows }] = await Promise.all([
      admin.from('profiles').select('created_at').gte('created_at', since),
      admin.from('documents').select('created_at').gte('created_at', since),
      admin.from('documents').select('type').gte('created_at', since),
    ]);

    const documentsByType = countByField(typeRows as any[], 'type');

    return json({
      generatedAt: now.toISOString(),
      trendDays: TREND_DAYS,
      totals: { companies, profiles, admins, workers, customers, documents, jobs },
      subscriptions: { pro, trialing, starter, override, monthly, annual },
      revenue: {
        mrrPence: monthly * PRO_MONTHLY_PENCE + Math.round(annual * (PRO_ANNUAL_PENCE / 12)),
        monthlyCount: monthly,
        annualCount: annual,
      },
      expiring: {
        trials: endingTrials ?? [],
        subscriptions: endingSubs ?? [],
      },
      signupsByWeek: bucketByWeek((signupRows ?? []) as any, TREND_DAYS),
      documentsByWeek: bucketByWeek((docRows ?? []) as any, TREND_DAYS),
      documentsByType,
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Failed to build stats' }, 500);
  }
});
