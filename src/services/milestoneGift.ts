// Milestone "gift" mechanic. When a user crosses a usage threshold (e.g. 5
// certificates created), we extend their in-app Pro trial by N days — given
// unconditionally so it stays compliant with App Review 5.6.1 (no
// incentivized reviews). The gift is granted once per user per milestone,
// tracked in AsyncStorage.
//
// Implementation notes:
//   - We extend trial_ends_at = max(current, now()) + days · 86_400_000.
//     For Starter users this gives real Pro access. For already-paid Pro
//     users it costs nothing — they're already Pro until their real expiry,
//     and the trial extension simply sits there as a fallback.
//   - The check fires on dashboard mount; cheap, idempotent, safely no-ops
//     if the milestone is already granted.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../config/supabase';

export type Milestone = {
  id: string;
  /** Number of CP12 certificates required. */
  threshold: number;
  /** Days of Pro to add. */
  days: number;
  title: string;
  message: string;
};

export const MILESTONES: Milestone[] = [
  {
    id: 'first_5_certs',
    threshold: 5,
    days: 7,
    title: 'Nice work — 5 certificates in!',
    message: "We've added 7 extra days of Pro to your account as a thank-you. Keep going.",
  },
];

const storageKey = (userId: string) => `@gift_milestones_${userId}`;

async function readGranted(userId: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

async function persistGranted(userId: string, granted: Set<string>) {
  try {
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify([...granted]));
  } catch {
    /* best-effort; not worth blocking the gift on storage failure */
  }
}

/**
 * Checks usage and grants any milestone the user has earned but not received.
 * Returns the milestone that was just granted (so the caller can show a
 * celebratory modal), or null if nothing to do.
 */
export async function checkAndGrantMilestone(
  userId: string,
  companyId: string,
): Promise<Milestone | null> {
  if (!userId || !companyId) return null;

  const granted = await readGranted(userId);
  const pending = MILESTONES.filter((m) => !granted.has(m.id));
  if (pending.length === 0) return null;

  // Cheap: one HEAD count query for CP12s in the user's company.
  const { count } = await supabase
    .from('documents')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq('type', 'cp12');
  const certCount = count ?? 0;

  // Pick the highest-threshold milestone the user has earned (so reaching a
  // higher tier without having seen the lower one still feels good).
  const earned = pending
    .filter((m) => certCount >= m.threshold)
    .sort((a, b) => b.threshold - a.threshold)[0];
  if (!earned) return null;

  // Extend trial: greater of (current trial end, now) + earned.days.
  const { data } = await supabase
    .from('profiles')
    .select('trial_ends_at')
    .eq('id', userId)
    .maybeSingle();
  const currentMs = data?.trial_ends_at
    ? new Date(data.trial_ends_at as string).getTime()
    : 0;
  const baseMs = Math.max(currentMs, Date.now());
  const newEnd = new Date(baseMs + earned.days * 86_400_000).toISOString();
  await supabase
    .from('profiles')
    .update({ trial_ends_at: newEnd })
    .eq('id', userId);

  granted.add(earned.id);
  await persistGranted(userId, granted);
  return earned;
}
