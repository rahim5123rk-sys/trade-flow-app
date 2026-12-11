// Turning what an engineer said into a timestamp.
//
// "book in a job at 9pm tomorrow" is the actual instruction. The previous
// parser took "2026-12-18" and a separate "09:00" and refused anything else,
// which pushed the work onto the model — and a model computing a date has to
// know today's date and the engineer's timezone, neither of which it reliably
// does. Getting that wrong books a job on the wrong day and nothing visibly
// fails.
//
// So the server resolves the phrase, because the server knows what time it is.
// Two consequences worth stating:
//
//  * Everything is resolved in Europe/London, not UTC. A UK engineer saying
//    "9pm" in July means 21:00 BST, which is 20:00 UTC. Edge functions run in
//    UTC, so a naive Date.UTC() would book every summer job an hour early.
//  * Every result carries a human-readable `resolved` string. A relative date
//    is a guess about intent, so the tool echoes back "Friday 12 December at
//    9:00pm" and a wrong guess is visible rather than silent.
//
// No imports: this has to load under the test runner as well as Deno.

export interface ParsedWhen {
  /** Epoch milliseconds, which is what jobs.scheduled_date stores. */
  timestamp: number;
  /** "Friday 12 December 2026 at 9:00pm" — echo this back to the engineer. */
  resolved: string;
  /** True when no time was given and 9am was assumed. */
  assumedTime: boolean;
}

export interface ParseOptions {
  /** Overridable so tests are not hostage to the clock. */
  now?: number;
  timeZone?: string;
}

const DEFAULT_ZONE = 'Europe/London';
const DEFAULT_HOUR = 9;

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3, weds: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3,
  april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

/** Named times, because engineers say "tomorrow morning", not "09:00". */
const NAMED_TIMES: Record<string, [number, number]> = {
  midnight: [0, 0],
  morning: [9, 0],
  midday: [12, 0],
  noon: [12, 0],
  lunchtime: [12, 30],
  afternoon: [13, 0],
  evening: [18, 0],
  tonight: [18, 0],
  night: [18, 0],
};

// ─── Timezone arithmetic ────────────────────────────────────────

/** How far ahead of UTC the zone is, at a given instant. */
function zoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });

  const parts: Record<string, string> = {};
  for (const part of format.formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }

  // Some implementations render midnight as hour 24 under hour12: false.
  const hour = parts.hour === '24' ? 0 : Number(parts.hour);
  const asIfUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    hour, Number(parts.minute), Number(parts.second),
  );
  return (asIfUtc - utcMs) / 60000;
}

/** A wall-clock time in the zone, as epoch milliseconds. */
function fromZonedParts(
  y: number, m: number, d: number, hour: number, minute: number, timeZone: string,
): number {
  const guess = Date.UTC(y, m - 1, d, hour, minute, 0);
  const offset = zoneOffsetMinutes(guess, timeZone);
  const result = guess - offset * 60000;

  // Within an hour of a DST change the first offset can be the wrong side of
  // the transition, so take the offset measured at the answer instead.
  const settled = zoneOffsetMinutes(result, timeZone);
  return settled === offset ? result : guess - settled * 60000;
}

/** Today's date, and weekday, in the zone rather than in UTC. */
function zonedToday(utcMs: number, timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  });
  const parts: Record<string, string> = {};
  for (const part of format.formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS[parts.weekday.toLowerCase()] ?? 0,
  };
}

function addDays(y: number, m: number, d: number, days: number) {
  const moved = new Date(Date.UTC(y, m - 1, d + days));
  return {
    year: moved.getUTCFullYear(),
    month: moved.getUTCMonth() + 1,
    day: moved.getUTCDate(),
  };
}

// ─── Reading the phrase ─────────────────────────────────────────

interface TimeOfDay { hour: number; minute: number; explicit: boolean; }

/**
 * Pull a time out of the phrase.
 *
 * "9pm", "9.30pm", "9:30 pm", "21:00", "midday", "tomorrow morning". A bare
 * number is deliberately NOT treated as a time: "book 2 jobs" must not become
 * 02:00.
 */
function readTime(phrase: string): {time: TimeOfDay; rest: string} {
  // 12-hour, with optional minutes separated by : or .
  const twelve = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/.exec(phrase);
  if (twelve) {
    let hour = Number(twelve[1]) % 12;
    if (twelve[3] === 'pm') hour += 12;
    return {
      time: {hour, minute: Number(twelve[2] ?? 0), explicit: true},
      rest: phrase.replace(twelve[0], ' '),
    };
  }

  // 24-hour, which needs the colon to be unambiguous.
  const twentyFour = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(phrase);
  if (twentyFour) {
    return {
      time: {hour: Number(twentyFour[1]), minute: Number(twentyFour[2]), explicit: true},
      rest: phrase.replace(twentyFour[0], ' '),
    };
  }

  for (const [name, [hour, minute]] of Object.entries(NAMED_TIMES)) {
    const named = new RegExp(`\\b${name}\\b`).exec(phrase);
    if (named) {
      // "tonight" and "night" also carry the day, so leave them in the string
      // for the date reader.
      const keepForDate = name === 'tonight';
      return {
        time: {hour, minute, explicit: true},
        rest: keepForDate ? phrase : phrase.replace(named[0], ' '),
      };
    }
  }

  return {time: {hour: DEFAULT_HOUR, minute: 0, explicit: false}, rest: phrase};
}

interface DayParts { year: number; month: number; day: number; }

/** Pull a date out of the phrase, relative to today in the zone. */
function readDate(phrase: string, now: number, timeZone: string): DayParts | null {
  const today = zonedToday(now, timeZone);

  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(phrase);
  if (iso) {
    return {year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3])};
  }

  // UK order: 18/12 or 18/12/2026. Day first, which is why this cannot be
  // handed to Date.parse().
  const slashed = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(phrase);
  if (slashed) {
    const year = slashed[3]
      ? Number(slashed[3].length === 2 ? `20${slashed[3]}` : slashed[3])
      : today.year;
    return {year, month: Number(slashed[2]), day: Number(slashed[1])};
  }

  // "18 December", "18th Dec", "December 18"
  const dayMonth = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\b/.exec(phrase);
  if (dayMonth && MONTHS[dayMonth[2]]) {
    const month = MONTHS[dayMonth[2]];
    // A date already past this year means next year: "book 3 January" said in
    // December is three weeks away, not eleven months ago.
    const year = month < today.month ? today.year + 1 : today.year;
    return {year, month, day: Number(dayMonth[1])};
  }
  const monthDay = /\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(phrase);
  if (monthDay && MONTHS[monthDay[1]]) {
    const month = MONTHS[monthDay[1]];
    const year = month < today.month ? today.year + 1 : today.year;
    return {year, month, day: Number(monthDay[2])};
  }

  if (/\bday after tomorrow\b/.test(phrase)) {
    return addDays(today.year, today.month, today.day, 2);
  }
  if (/\btomorrow\b|\btomoz\b|\btmrw\b/.test(phrase)) {
    return addDays(today.year, today.month, today.day, 1);
  }
  if (/\btoday\b|\btonight\b|\bthis morning\b|\bthis afternoon\b|\bthis evening\b/.test(phrase)) {
    return {year: today.year, month: today.month, day: today.day};
  }

  const inDays = /\bin (\d{1,2}) days?\b/.exec(phrase);
  if (inDays) {
    return addDays(today.year, today.month, today.day, Number(inDays[1]));
  }
  const inWeeks = /\bin (\d{1,2}) weeks?\b/.exec(phrase);
  if (inWeeks) {
    return addDays(today.year, today.month, today.day, Number(inWeeks[1]) * 7);
  }

  // A weekday name. "Tuesday" and "next Tuesday" both mean the next Tuesday
  // strictly after today: someone who means today says "today", and resolving
  // to today risks booking a job for a time that has already passed. The
  // resolved string makes the choice visible either way.
  for (const [name, index] of Object.entries(WEEKDAYS)) {
    if (!new RegExp(`\\b${name}\\b`).test(phrase)) continue;
    let ahead = (index - today.weekday + 7) % 7;
    if (ahead === 0) ahead = 7;
    if (/\bweek after next\b/.test(phrase)) ahead += 7;
    return addDays(today.year, today.month, today.day, ahead);
  }

  return null;
}

function describe(timestamp: number, timeZone: string): string {
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date(timestamp));
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(new Date(timestamp));
  return `${day} at ${clock.replace(/\s/g, '')}`;
}

/**
 * Resolve a spoken date and time.
 *
 * Returns null rather than guessing when there is no date in the phrase at
 * all — a job silently booked for today is worse than a request that comes
 * back asking which day.
 */
export function parseWhenPhrase(
  phrase: unknown,
  options: ParseOptions = {},
): ParsedWhen | null {
  if (typeof phrase !== 'string') return null;

  const timeZone = options.timeZone ?? DEFAULT_ZONE;
  const now = options.now ?? Date.now();

  const cleaned = phrase
    .toLowerCase()
    .replace(/[,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const {time, rest} = readTime(cleaned);
  const date = readDate(rest, now, timeZone);
  if (!date) return null;

  const timestamp = fromZonedParts(
    date.year, date.month, date.day, time.hour, time.minute, timeZone,
  );
  if (!Number.isFinite(timestamp)) return null;

  return {
    timestamp,
    resolved: describe(timestamp, timeZone),
    assumedTime: !time.explicit,
  };
}

/**
 * Resolve whatever a caller sent for "when".
 *
 * Accepts, in order of precision: epoch milliseconds, an exact date with an
 * optional separate time, and finally a spoken phrase. The exact forms are
 * tried first so an integration that already sends "2026-12-18" keeps its
 * precision and never goes near the phrase reader.
 */
export function resolveWhen(
  value: unknown,
  time?: unknown,
  options: ParseOptions = {},
): ParsedWhen | null {
  const timeZone = options.timeZone ?? DEFAULT_ZONE;

  // Already a timestamp.
  if (typeof value === 'number' && Number.isFinite(value)) {
    return {timestamp: value, resolved: describe(value, timeZone), assumedTime: false};
  }

  const raw = typeof value === 'string' ? value.trim() : '';
  const clock = typeof time === 'string' ? time.trim() : '';
  if (!raw) return null;

  // An exact date, with the time either alongside or in the same string.
  const exact = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (exact) {
    const parsedTime = parseWhenPhrase(`${raw} ${clock}`.trim(), {...options, timeZone});
    if (parsedTime) return parsedTime;
  }

  const phrase = clock ? `${raw} ${clock}` : raw;
  const spoken = parseWhenPhrase(phrase, {...options, timeZone});
  if (spoken) return spoken;

  // An ISO timestamp from a system rather than a person.
  const iso = Date.parse(raw);
  if (Number.isFinite(iso)) {
    return {timestamp: iso, resolved: describe(iso, timeZone), assumedTime: false};
  }

  return null;
}

/** Just the timestamp, for range filters that have no use for the wording. */
export function parseScheduledDate(value: unknown, time?: unknown): number | null {
  return resolveWhen(value, time)?.timestamp ?? null;
}
