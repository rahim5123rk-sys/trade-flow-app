import {isGasFormDocument} from './documentFilters';
import {resolveDocumentGrandTotal} from './documentTotals';

/**
 * The figures on the documents screen.
 *
 * Pulled out of the screen because they were being computed from whatever the
 * paginated list happened to hold — fifty rows — so the Revenue tile showed
 * the first page's worth and climbed as you scrolled. The website, querying
 * the database, showed the real figure; the app showed about a tenth of it.
 *
 * Keeping the arithmetic pure and separate from the fetch means the totals can
 * be tested against a known set, which is the only way to be sure a revenue
 * figure is right.
 */
export interface StatsDocument {
  type?: string | null;
  status?: string | null;
  reference?: string | null;
  payment_info?: unknown;
  created_at?: string | null;
  items?: unknown;
  discount_percent?: number | string | null;
  total?: number | string | null;
}

export interface DocumentStats {
  revenue: number;
  paid: number;
  unpaid: number;
  overdue: number;
  /** Invoices counted, not documents. */
  invoiceCount: number;
  invoices: number;
  quotes: number;
  gasForms: number;
  gasCertsYTD: number;
  actionNeeded: number;
}

const ACTION_NEEDED = new Set(['Draft', 'Unpaid', 'Overdue', 'Declined']);

export const EMPTY_STATS: DocumentStats = {
  revenue: 0, paid: 0, unpaid: 0, overdue: 0, invoiceCount: 0,
  invoices: 0, quotes: 0, gasForms: 0, gasCertsYTD: 0, actionNeeded: 0,
};

export function computeDocumentStats(
  documents: StatsDocument[] | null | undefined,
  now: Date = new Date(),
): DocumentStats {
  const all = Array.isArray(documents) ? documents : [];
  const gasForm = (d: StatsDocument) => isGasFormDocument(d as never);

  const invoices = all.filter(d => d.type === 'invoice' && !gasForm(d));
  const quotes = all.filter(d => d.type === 'quote' && !gasForm(d));
  const gasForms = all.filter(gasForm);

  // Derived from each document's line items rather than the stored `total`
  // column, because rows written before the VAT fix hold the VAT-exclusive
  // figure. Historical invoices then report what they were actually issued
  // for, without rewriting financial records.
  const sumOf = (list: StatsDocument[]) =>
    list.reduce((sum, d) => sum + resolveDocumentGrandTotal(d as never), 0);

  const year = now.getFullYear();

  return {
    revenue: sumOf(invoices),
    paid: sumOf(invoices.filter(d => d.status === 'Paid')),
    unpaid: sumOf(invoices.filter(d => d.status === 'Unpaid' || d.status === 'Overdue')),
    overdue: sumOf(invoices.filter(d => d.status === 'Overdue')),
    invoiceCount: invoices.length,
    invoices: invoices.length,
    quotes: quotes.length,
    gasForms: gasForms.length,
    gasCertsYTD: gasForms.filter(d => {
      if (!d.created_at) return false;
      const created = new Date(d.created_at);
      return !Number.isNaN(created.getTime()) && created.getFullYear() === year;
    }).length,
    actionNeeded: all.filter(d => ACTION_NEEDED.has(String(d.status ?? ''))).length,
  };
}
