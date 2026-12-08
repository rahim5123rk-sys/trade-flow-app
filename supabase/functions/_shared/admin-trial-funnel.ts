// Trial conversion arithmetic, extracted for Node testing like the other
// _shared helpers.
//
// The definitions matter more than the maths here, because a conversion rate
// is quoted and acted on:
//
//  - Only trials that have ALREADY ENDED count in the rate. Someone still
//    inside their trial has neither converted nor lapsed, and including them
//    drags the rate down by counting an undecided outcome as a failure.
//  - An admin-granted override is NOT a conversion. The person is on Pro
//    because we put them there, and counting that as the trial working would
//    flatter the number we are trying to measure.
//  - A lapsed-then-returned subscriber counts as converted: they are paying
//    now, which is what the rate is about.

export interface FunnelProfile {
  subscription_tier?: string | null;
  subscription_expires_at?: string | null;
  trial_ends_at?: string | null;
  admin_override?: boolean | null;
  admin_override_expires_at?: string | null;
}

export interface TrialFunnel {
  /** Trials that have not finished yet — outcome unknown. */
  inTrial: number;
  /** Finished a trial and is paying. */
  converted: number;
  /** Finished a trial and is not paying. */
  lapsed: number;
  /** On Pro by grant, not by payment. Reported separately, never as converted. */
  granted: number;
  /** converted / (converted + lapsed), or null when no trial has finished. */
  conversionRate: number | null;
  /** How many decided outcomes the rate is based on. */
  decided: number;
}

function isLive(value: string | null | undefined, nowMs: number): boolean {
  if (!value) return true; // no expiry recorded means open-ended
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return true; // unparseable is a data problem, not a lapse
  return ms > nowMs;
}

export function trialFunnel(
  profiles: FunnelProfile[] | null | undefined,
  now: Date = new Date(),
): TrialFunnel {
  const nowMs = now.getTime();
  let inTrial = 0, converted = 0, lapsed = 0, granted = 0;

  for (const p of profiles ?? []) {
    const trialEndsMs = p?.trial_ends_at ? new Date(p.trial_ends_at).getTime() : NaN;
    const hasTrial = Number.isFinite(trialEndsMs);
    const trialOver = hasTrial && trialEndsMs <= nowMs;

    const grantedPro = p?.admin_override === true && isLive(p.admin_override_expires_at, nowMs);
    if (grantedPro) granted++;

    if (hasTrial && !trialOver) {
      inTrial++;
      continue;
    }
    if (!trialOver) continue; // never had a trial — outside this funnel entirely

    const paying = p?.subscription_tier === 'pro'
      && isLive(p.subscription_expires_at, nowMs)
      && !grantedPro;

    if (paying) converted++;
    else lapsed++;
  }

  const decided = converted + lapsed;
  return {
    inTrial,
    converted,
    lapsed,
    granted,
    decided,
    // Null rather than 0 when nothing has resolved: "0%" claims a measured
    // failure where there is simply no evidence yet.
    conversionRate: decided > 0 ? Math.round((converted / decided) * 1000) / 10 : null,
  };
}
