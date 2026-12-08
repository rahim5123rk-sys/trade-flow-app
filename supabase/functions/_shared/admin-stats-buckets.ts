// Pure time-bucketing for admin-stats, extracted so it can be unit-tested
// from Node (`tsx --test`) without Deno-only imports — the same reason
// admin-auth-parse.ts exists.
//
// Week boundaries are the fiddly part: a naive bucket keyed off the raw date
// puts Sunday and Monday in different weeks depending on the locale, and a
// quiet week vanishes from the series instead of showing a zero, which makes
// a chart lie about its own x-axis.

/** Monday-start ISO date (YYYY-MM-DD) for the week a timestamp falls in. */
export function weekStart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`unparseable date: ${iso}`);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  d.setUTCDate(d.getUTCDate() - day);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

/**
 * Every week in the window pre-seeded to zero, so the series is continuous.
 * `now` is injectable to keep this testable.
 */
export function emptyWeeks(days: number, now: Date = new Date()): Map<string, number> {
  const weeks = new Map<string, number>();
  const cursor = new Date(now.getTime());
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCDate(cursor.getUTCDate() - days);
  while (cursor.getTime() <= now.getTime()) {
    weeks.set(weekStart(cursor.toISOString()), 0);
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return weeks;
}

export interface WeekBucket {
  week: string;
  count: number;
}

/**
 * Count rows into weekly buckets, oldest first. Rows outside the window and
 * rows with no usable timestamp are ignored rather than throwing — this runs
 * over whatever is in the database, which includes older rows written before
 * some columns existed.
 */
export function bucketByWeek(
  rows: Array<{created_at?: string | null}> | null | undefined,
  days: number,
  now: Date = new Date(),
): WeekBucket[] {
  const weeks = emptyWeeks(days, now);
  for (const row of rows ?? []) {
    const created = row?.created_at;
    if (!created) continue;
    let key: string;
    try {
      key = weekStart(created);
    } catch {
      continue;
    }
    if (weeks.has(key)) weeks.set(key, (weeks.get(key) ?? 0) + 1);
  }
  return [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, count]) => ({week, count}));
}

/** Group a column into {value, count}, commonest first. */
export function countByField<T extends Record<string, any>>(
  rows: T[] | null | undefined,
  field: keyof T,
  fallback = 'unknown',
): Array<{type: string; count: number}> {
  const tally: Record<string, number> = {};
  for (const row of rows ?? []) {
    const key = (row?.[field] ?? fallback) || fallback;
    tally[String(key)] = (tally[String(key)] ?? 0) + 1;
  }
  return Object.entries(tally)
    .map(([type, count]) => ({type, count}))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

/** UTC calendar day (YYYY-MM-DD) for a timestamp. */
export function dayStart(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`unparseable date: ${iso}`);
  return d.toISOString().slice(0, 10);
}

/** Every day in the window pre-seeded to zero. */
export function emptyDays(days: number, now: Date = new Date()): Map<string, number> {
  const out = new Map<string, number>();
  const cursor = new Date(now.getTime());
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCDate(cursor.getUTCDate() - days);
  while (cursor.getTime() <= now.getTime()) {
    out.set(dayStart(cursor.toISOString()), 0);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

export function bucketByDay(
  rows: Array<{created_at?: string | null}> | null | undefined,
  days: number,
  now: Date = new Date(),
): WeekBucket[] {
  const buckets = emptyDays(days, now);
  for (const row of rows ?? []) {
    const created = row?.created_at;
    if (!created) continue;
    let key: string;
    try { key = dayStart(created); } catch { continue; }
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, count]) => ({week, count}));
}

/** Above this many days, daily buckets are too dense to read. */
export const DAILY_MAX_DAYS = 31;

export type Granularity = 'day' | 'week';

/**
 * Bucket at whatever granularity suits the range.
 *
 * A year of daily points is ~365 columns in a few hundred pixels — unreadable,
 * and slow to render. A fortnight of weekly points is two columns, which is not
 * a trend. The range picks the unit rather than the caller guessing.
 */
export function bucketSeries(
  rows: Array<{created_at?: string | null}> | null | undefined,
  days: number,
  now: Date = new Date(),
): {granularity: Granularity; points: WeekBucket[]} {
  if (days <= DAILY_MAX_DAYS) {
    return {granularity: 'day', points: bucketByDay(rows, days, now)};
  }
  return {granularity: 'week', points: bucketByWeek(rows, days, now)};
}
