/**
 * The "1 August 2026" date format used by documents.expiry_date and
 * documents.issue_date.
 *
 * These columns hold display text rather than dates, which predates this
 * module. That is why a date field has to parse its own value back out to put
 * a picker on it, and why the parsing needs to be forgiving: rows exist that
 * were typed by hand when both fields were free text, so the format is only a
 * convention, not a guarantee.
 */

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

/** "1 August 2026" — the canonical form written back to the database. */
export function formatHumanDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Parse a stored date string.
 *
 * Handles the canonical "1 August 2026" first, then falls back to Date.parse
 * for anything a user typed while these were plain text fields — ISO dates,
 * "Aug 1 2026", and so on. Returns null when nothing usable can be read,
 * rather than an Invalid Date that would surface as NaN downstream.
 */
export function parseHumanDate(value: string | null | undefined): Date | null {
  if (!value || !value.trim()) return null;

  const trimmed = value.trim();
  const match = trimmed.toLowerCase().match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (match) {
    const day = parseInt(match[1], 10);
    const month = MONTHS.indexOf(match[2]);
    const year = parseInt(match[3], 10);
    if (month >= 0 && day >= 1 && day <= 31) {
      const parsed = new Date(year, month, day);
      // Rejects "31 February 2026", which JS would roll into March.
      if (parsed.getDate() === day && parsed.getMonth() === month) return parsed;
      return null;
    }
    return null;
  }

  const fallback = Date.parse(trimmed);
  return Number.isNaN(fallback) ? null : new Date(fallback);
}

/** Epoch ms for a stored date string, or null. Used to schedule reminders. */
export function parseHumanDateMs(value: string | null | undefined): number | null {
  return parseHumanDate(value)?.getTime() ?? null;
}

/**
 * A Date to seed a picker with when the field is empty or unreadable.
 * `fallbackDaysAhead` lets a due date open a sensible distance out rather
 * than on today.
 */
export function dateForPicker(
  value: string | null | undefined,
  fallbackDaysAhead = 0,
): Date {
  const parsed = parseHumanDate(value);
  if (parsed) return parsed;

  const seed = new Date();
  if (fallbackDaysAhead) seed.setDate(seed.getDate() + fallbackDaysAhead);
  return seed;
}
