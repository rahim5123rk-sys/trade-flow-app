// Helpers for building safe PostgREST `.or(...)` search filters.

/**
 * PostgREST parses `.or()` as a comma-separated list wrapped in parentheses, so
 * a raw user term containing `,`, `(`, `)` or `*` corrupts the filter (or errors
 * the whole query). Strip those characters; ilike still matches the rest.
 */
export function sanitizeSearchTerm(term: string): string {
  return term.replace(/[,()*]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Extract a plain integer (digits only) from a term, or null if none. */
export function numericPart(term: string): number | null {
  const digits = term.replace(/\D/g, '');
  if (!digits) return null;
  const n = parseInt(digits, 10);
  return Number.isFinite(n) ? n : null;
}
