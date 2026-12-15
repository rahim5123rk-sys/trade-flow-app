/**
 * The week, Monday to Sunday.
 *
 * JavaScript counts days from Sunday, and following that put Sunday at the
 * front of the strip — so on a Friday the coming weekend was split in half:
 * Saturday sat at the end of this week and Sunday had already gone by at the
 * start of it. An engineer looking at "this week" on a Friday could not see
 * the Sunday they were working.
 *
 * Monday-first is both the UK convention and ISO 8601, and it keeps the
 * weekend together where it belongs — at the end.
 *
 * Extracted from the calendar screen so the arithmetic can be tested without
 * rendering React.
 */

/** Monday of the week containing `date`, at midnight. */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  // getDay(): 0 = Sunday … 6 = Saturday. Shift so Monday is 0 and Sunday is 6.
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** The seven days of the week containing `date`, Monday first. */
export function getWeekDays(date: Date): Date[] {
  const monday = startOfWeek(date);
  return Array.from({length: 7}, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}
