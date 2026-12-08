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
import { bucketSeries, countByField } from '../_shared/admin-stats-buckets.ts';
import { trialFunnel } from '../_shared/admin-trial-funnel.ts';

/** Pricing from the published plans, used to estimate recurring revenue. */
const PRO_MONTHLY_PENCE = 2000;
const PRO_ANNUAL_PENCE = 17999;

/**
 * Ranges the caller may ask for. An allowlist rather than an arbitrary number:
 * `days` arrives from the browser and feeds a query bound, so an unbounded
 * value would let anyone ask for the whole table.
 */
const ALLOWED_TREND_DAYS = [7, 28, 84, 182, 365] as const;
const DEFAULT_TREND_DAYS = 84;
/** A subscription or trial ending inside this window is worth surfacing. */
const EXPIRING_SOON_DAYS = 14;

/**
 * RevenueCat's aggregate metrics.
 *
 * Deliberately isolated in its own try/catch and returned as {ok:false,error}
 * rather than thrown: this is a third-party call on the critical path of a
 * dashboard that is mostly our own data, and RevenueCat being slow or the key
 * lacking scope must not blank the rest of the page.
 *
 * Note the API version. The rest of this codebase uses RevenueCat v1
 * (/v1/subscribers/{id}), but aggregate metrics only exist on v2, and v2
 * requires a key issued for v2 plus the v2 project id. A v1 key returns 401
 * here, which is reported as such rather than silently showing zeroes.
 */
async function revenueCatOverview(): Promise<Record<string, unknown>> {
  // The v2 key is separate on purpose: REVENUECAT_REST_API_KEY holds the v1
  // key that admin-refresh-subscription uses for per-account re-syncs, and
  // overwriting it would break that.
  const key = Deno.env.get('REVENUECAT_V2_API_KEY');
  const projectId = Deno.env.get('REVENUECAT_PROJECT_ID');

  if (!key) {
    return { ok: false, error: 'REVENUECAT_V2_API_KEY is not set (needs a v2-scoped key, separate from the v1 key)' };
  }
  if (!projectId) {
    return {
      ok: false,
      error: 'REVENUECAT_PROJECT_ID is not set (the v2 project id, e.g. proj1ab2c3d4)',
    };
  }

  try {
    const resp = await fetch(
      `https://api.revenuecat.com/v2/projects/${encodeURIComponent(projectId)}/metrics/overview`,
      { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } },
    );

    if (!resp.ok) {
      const body = await resp.text();
      return {
        ok: false,
        status: resp.status,
        error: resp.status === 401
          ? 'RevenueCat rejected the key. Aggregate metrics need a v2 API key; the one configured may be v1.'
          : `RevenueCat returned ${resp.status}: ${body.slice(0, 200)}`,
      };
    }

    const data = await resp.json();

    // Passed through with name, unit and period intact rather than flattened
    // to id->value. The unit distinguishes a count from an amount, and the
    // period says what window the figure covers — MRR is instantaneous while
    // Revenue is trailing 28 days, and showing them identically would imply
    // they are comparable.
    //
    // The currency is RevenueCat's own (USD here) and is reported as given.
    // Our own MRR estimate is GBP, so the two must not be merged or compared
    // without saying so.
    const metrics = (data?.metrics ?? []).map((m: any) => ({
      id: m?.id,
      name: m?.name ?? m?.id,
      value: m?.value,
      unit: m?.unit ?? '',
      period: m?.period ?? '',
      description: m?.description ?? '',
    }));

    return { ok: true, currency: data?.currency ?? null, metrics };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'RevenueCat request failed' };
  }
}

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

  let requested: number = DEFAULT_TREND_DAYS;
  try {
    const body = await req.json();
    const asked = Number(body?.days);
    if (ALLOWED_TREND_DAYS.includes(asked as any)) requested = asked;
  } catch {
    // No body, or not JSON — the default range is fine.
  }
  const TREND_DAYS = requested;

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

    const funnel = trialFunnel(subRows ?? [], now);

    // Trials and paid periods about to lapse — the actionable list.
    const [{ data: endingTrials }, { data: endingSubs }] = await Promise.all([
      admin.from('profiles')
        .select('id, display_name, email, trial_ends_at')
        .gt('trial_ends_at', now.toISOString())
        .lt('trial_ends_at', soon)
        .order('trial_ends_at', { ascending: true })
        .limit(25),
      admin.from('profiles')
        .select('id, display_name, email, subscription_expires_at, subscription_type')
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

    // Started last so its latency overlaps nothing else we still need.
    const revenueCat = await revenueCatOverview();

    return json({
      generatedAt: now.toISOString(),
      trialFunnel: funnel,
      revenueCat,
      trendDays: TREND_DAYS,
      allowedTrendDays: ALLOWED_TREND_DAYS,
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
      signups: bucketSeries((signupRows ?? []) as any, TREND_DAYS),
      documents: bucketSeries((docRows ?? []) as any, TREND_DAYS),
      documentsByType,
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Failed to build stats' }, 500);
  }
});
