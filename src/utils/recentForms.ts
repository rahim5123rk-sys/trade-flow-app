import {FORM_REGISTRY, FormDefinition} from '../types/forms';

// Which certificate to put on the home screen, based on what gets issued.
//
// "Certificates" on the quick-actions row opens a picker of seven forms, and
// almost every engineer uses one or two of them over and over. Putting the one
// they actually issue on the home screen turns the common case from two taps
// into one, without taking the picker away for the rest.
//
// Ordered by how recently each type was last issued rather than by a count:
// an engineer who switches from servicing to installs for a fortnight should
// see installs, and a tally of the last two years would keep insisting on
// services.

/** Only the fields this needs, so a caller can select just these columns. */
export interface RecentDocumentRow {
  type?: string | null;
  payment_info?: string | null;
  created_at?: string | null;
}

/**
 * Gas forms set documents.type to the payload kind, so that is the first place
 * to look. Falling back to the locked payload covers rows written before that
 * was true, and costs a JSON parse only when the column is empty.
 */
function kindOf(row: RecentDocumentRow): string {
  const direct = (row.type ?? '').trim();
  if (direct) return direct;

  const raw = row.payment_info;
  if (!raw || typeof raw !== 'string' || !raw.trimStart().startsWith('{')) return '';
  try {
    const parsed = JSON.parse(raw) as {kind?: unknown};
    return typeof parsed?.kind === 'string' ? parsed.kind : '';
  } catch {
    return '';
  }
}

/**
 * The form types most recently issued, newest first, deduplicated.
 *
 * Invoices and quotes are excluded: they already have their own tiles, so
 * surfacing them again would push the certificates off the row.
 */
export function recentFormTypes(
  rows: RecentDocumentRow[] | null | undefined,
  limit = 2,
): FormDefinition[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const byType = new Map<string, number>();
  for (const row of rows) {
    const kind = kindOf(row);
    if (!kind || kind === 'invoice' || kind === 'quote') continue;
    const when = row.created_at ? new Date(row.created_at).getTime() : 0;
    const seen = byType.get(kind);
    // Rows usually arrive newest-first, but do not rely on it.
    if (seen === undefined || when > seen) byType.set(kind, when);
  }

  return [...byType.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind]) => FORM_REGISTRY.find(form => form.type === kind))
    // An unknown kind — a form removed from the registry, or a typo in old
    // data — is dropped rather than rendered as a tile that goes nowhere.
    .filter((form): form is FormDefinition => !!form && form.available)
    .slice(0, Math.max(0, limit));
}
