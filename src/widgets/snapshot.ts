// What the widgets read.
//
// A widget cannot make an authenticated Supabase call on a timeline refresh —
// it wakes up without the app, without a session, and with seconds of budget.
// So the app writes a small snapshot into the shared App Group container
// whenever it refreshes, and the widget only ever reads that file. Cheap,
// works offline, and survives the app being killed.
//
// Everything in here is pure so the decisions can be tested: which job counts
// as "next" is not as obvious as it looks, and getting it wrong means an
// engineer glances at their phone and drives to the wrong house.

export interface SnapshotJob {
  id: string;
  reference: string | null;
  title: string | null;
  status: string | null;
  /** Epoch milliseconds, as jobs.scheduled_date stores it. */
  scheduled_date: number | null;
  customer_snapshot: {
    name?: string | null;
    address?: string | null;
    address_line_1?: string | null;
    city?: string | null;
    postal_code?: string | null;
    phone?: string | null;
  } | null;
}

export interface WidgetNextJob {
  id: string;
  /** "09:00" — the wall-clock time, for the hero line. */
  time: string;
  /**
   * Whether `relative` already contains the clock time.
   *
   * "Tomorrow 10:00" does; "In 25 min" does not. The widget showed both side
   * by side, so a job tomorrow read "Tomorrow 10:00" with a second "10:00"
   * underneath it. Sniffing for a colon in Swift would work and would be a
   * lie waiting to happen the first time a label contains one for another
   * reason, so the decision is made here, where the label is built.
   */
  relativeIncludesTime: boolean;
  /** "in 25 min", "tomorrow", "now" — what the widget actually shows large. */
  relative: string;
  /** True when the job is today, which changes how the widget reads. */
  today: boolean;
  customer: string;
  /** Tappable in the widget, so it has to be a dialable string or empty. */
  phone: string;
  /** One line, for display. */
  address: string;
  /** Opens Maps. Fuller than the display line. */
  mapsQuery: string;
  title: string;
}

export interface WidgetSnapshot {
  /** Bumped when the shape changes, so an old widget can refuse politely. */
  version: 1;
  generatedAt: number;
  nextJob: WidgetNextJob | null;
  /**
   * The next few jobs after this one.
   *
   * The large widget had its content in the top third and two thirds of
   * nothing underneath. This is what fills it: a run of what is coming, which
   * is the only thing a widget that size can offer over the medium one.
   */
  upcoming: WidgetNextJob[];
  /** Jobs still to come today, including the next one. */
  remainingToday: number;
  /** Shown when there is no next job at all. */
  emptyReason: 'none_scheduled' | 'day_done' | null;
}

/** Statuses that mean the job is behind you. */
const FINISHED = new Set(['complete', 'completed', 'paid', 'cancelled']);

function isFinished(status: string | null | undefined): boolean {
  return FINISHED.has(String(status ?? '').trim().toLowerCase());
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function isSameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b);
}

/**
 * How long until the job, in words.
 *
 * Relative beats absolute on a widget: mid-morning, "09:00" makes you do
 * arithmetic, "in 25 min" does not. Past a couple of hours the arithmetic
 * stops being the hard part and the clock time is clearer, so it switches.
 */
export function relativeLabel(scheduled: number, now: number): string {
  const minutes = Math.round((scheduled - now) / 60000);

  // Every branch returns a label that stands alone as the widget's headline,
  // so every branch is capitalised. The date branch comes back capitalised
  // from the formatter ("Mon 21 Dec"), which is what made a hand-written
  // "tomorrow" look like a mistake sitting beside it.
  if (minutes <= -60) return 'Started';
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `In ${minutes} min`;

  if (isSameDay(scheduled, now)) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours <= 3) {
      return rest === 0 ? `In ${hours} hr` : `In ${hours} hr ${rest} min`;
    }
    return formatTime(scheduled);
  }

  const tomorrow = startOfDay(now) + 86400000;
  if (isSameDay(scheduled, tomorrow)) return `Tomorrow ${formatTime(scheduled)}`;

  return new Date(scheduled).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/**
 * The address, on one line, without the repeats.
 *
 * Same problem the invoice had: engineers name customers after properties, so
 * the address and the name are often the same string. The widget shows the
 * customer above the address, and printing both would waste a line of a very
 * small space.
 */
export function addressLine(
  snapshot: SnapshotJob['customer_snapshot'],
  exclude?: string,
): string {
  const parts = [
    text(snapshot?.address_line_1),
    text(snapshot?.city),
    text(snapshot?.postal_code),
  ].filter(Boolean);

  const fallback = text(snapshot?.address);
  const line = parts.length > 0
    ? parts.join(', ')
    : (fallback && fallback.toLowerCase() !== 'no address provided' ? fallback : '');

  if (!line) return '';
  if (exclude && line.toLowerCase() === exclude.trim().toLowerCase()) return '';
  return line;
}

/**
 * The job to show.
 *
 * "Next" means the earliest unfinished job that has not already been and gone.
 * Three decisions behind that:
 *
 *  * A job that started within the last hour still shows, labelled "now" — an
 *    engineer running late wants the address of the job they are heading to,
 *    not the one after it.
 *  * Finished and cancelled jobs are skipped whatever their time, because a
 *    completed morning job is not what anyone is driving to.
 *  * If nothing is left today, the next upcoming job shows instead, dated. A
 *    blank widget at four in the afternoon is wasted space; tomorrow's first
 *    job is the thing worth knowing.
 */
export function buildWidgetSnapshot(
  jobs: SnapshotJob[] | null | undefined,
  now: number = Date.now(),
): WidgetSnapshot {
  const dated = (Array.isArray(jobs) ? jobs : [])
    .filter(job => typeof job?.scheduled_date === 'number' && Number.isFinite(job.scheduled_date));

  const scheduled = dated
    .filter(job => !isFinished(job.status))
    .sort((a, b) => (a.scheduled_date! - b.scheduled_date!));

  // An hour's grace, so a job you are late for is still the one shown.
  const cutoff = now - 3600000;
  const upcoming = scheduled.filter(job => job.scheduled_date! >= cutoff);

  const remainingToday = upcoming.filter(job => isSameDay(job.scheduled_date!, now)).length;
  const next = upcoming[0] ?? null;

  if (!next) {
    // Asked of every dated job, not the unfinished ones: by this point they
    // have all been filtered out, so a day whose jobs are all complete would
    // otherwise read as a day with nothing booked.
    const hadJobsToday = dated.some(job => isSameDay(job.scheduled_date!, now));
    return {
      version: 1,
      generatedAt: now,
      nextJob: null,
      upcoming: [],
      remainingToday: 0,
      emptyReason: hadJobsToday ? 'day_done' : 'none_scheduled',
    };
  }

  return {
    version: 1,
    generatedAt: now,
    remainingToday,
    emptyReason: null,
    nextJob: toWidgetJob(next, now),
    // The first is the hero; these are the run behind it. Four is what the
    // large widget has room for without the rows becoming unreadable.
    upcoming: upcoming.slice(1, 5).map(job => toWidgetJob(job, now)),
  };
}

function toWidgetJob(job: SnapshotJob, now: number): WidgetNextJob {
  const snapshot = job.customer_snapshot;
  const customer = text(snapshot?.name) || 'No customer';
  const time = formatTime(job.scheduled_date!);
  const relative = relativeLabel(job.scheduled_date!, now);

  return {
    id: job.id,
    time,
    relative,
    relativeIncludesTime: relative.includes(time),
    today: isSameDay(job.scheduled_date!, now),
    customer,
    phone: text(snapshot?.phone),
    address: addressLine(snapshot, customer),
    // Maps gets the full thing even when the display line was suppressed as a
    // duplicate of the customer name — it still needs somewhere to go.
    mapsQuery: addressLine(snapshot) || customer,
    title: text(job.title) || 'Job',
  };
}
