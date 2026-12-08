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

/** Lower-cased searchable text for a document (reference, number, customer + site address). */
export function documentSearchText(doc: any): string {
  const s = doc?.customer_snapshot || {};
  const j = doc?.job_address || {};
  return [
    doc?.reference,
    doc?.number,
    s.name,
    s.company_name,
    s.address,
    s.address_line_1,
    s.city,
    s.postal_code,
    j.address_line_1,
    j.city,
    j.postcode,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** True when every token appears somewhere in the document's searchable text. */
export function documentMatchesTokens(doc: any, tokens: string[]): boolean {
  if (!tokens || tokens.length === 0) return true;
  const text = documentSearchText(doc);
  return tokens.every((t) => text.includes(t));
}
