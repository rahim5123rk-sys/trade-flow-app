import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../src/config/supabase';
import { useAuth } from '../src/context/AuthContext';
import { Document } from '../src/types';
import { buildDocumentTypeQueryFilters, DocumentFilterKey, matchesDocumentFilters } from '../src/utils/documentFilters';
import { withQueryTimeout } from '../src/utils/withTimeout';
import { documentMatchesTokens, numericPart, sanitizeSearchTerm } from '../src/utils/search';

const PAGE_SIZE = 50;

// documents.updated_at column is live in production as of migration
// 20260520000000_documents_updated_at.sql. A BEFORE UPDATE trigger keeps it
// in sync on every edit, so the "Sort by last modified" option uses real edit
// timestamps. HAS_UPDATED_AT remains as a kill-switch in case the column ever
// needs to be removed temporarily.
const HAS_UPDATED_AT = true;
const DOCUMENTS_SELECT = 'id, type, status, reference, created_at, updated_at, expiry_date, customer_snapshot, company_id, user_id, number, date, total, payment_info';

export type DocumentSortKey = 'updated_at_desc' | 'created_at_desc' | 'created_at_asc';

const SORT_CONFIG: Record<DocumentSortKey, {column: 'updated_at' | 'created_at'; ascending: boolean}> = {
  // When the updated_at column isn't live yet, fall back to created_at so the
  // "Last modified" option still returns rows. Effectively identical for
  // newly-created documents and degrades gracefully for old ones.
  updated_at_desc: {column: HAS_UPDATED_AT ? 'updated_at' : 'created_at', ascending: false},
  created_at_desc: {column: 'created_at', ascending: false},
  created_at_asc: {column: 'created_at', ascending: true},
};

interface UseDocumentsOptions {
  typeFilters?: DocumentFilterKey[];
  /** Sort order. Defaults to 'updated_at_desc' (most recently edited first). */
  sortBy?: DocumentSortKey;
}

export function useDocuments(options: UseDocumentsOptions = {}) {
  const { userProfile, role, session } = useAuth();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const filtersRef = useRef(options.typeFilters);
  filtersRef.current = options.typeFilters;
  const sortKey: DocumentSortKey = options.sortBy ?? 'updated_at_desc';
  const sortConfigRef = useRef(SORT_CONFIG[sortKey]);
  sortConfigRef.current = SORT_CONFIG[sortKey];

  const fetchPage = useCallback(async (cursor: string | null, searchTerm?: string, append = false) => {
    if (!userProfile?.company_id) return;

    try {
      const {column: sortColumn, ascending: sortAscending} = sortConfigRef.current;
      let query = supabase
        .from('documents')
        .select(DOCUMENTS_SELECT)
        .eq('company_id', userProfile.company_id)
        .order(sortColumn, { ascending: sortAscending })
        .limit(PAGE_SIZE);

      if (cursor) {
        // Pagination cursor compares against the active sort column so the
        // page boundary matches the visible order. lt() for descending, gt()
        // for ascending.
        query = sortAscending ? query.gt(sortColumn, cursor) : query.lt(sortColumn, cursor);
      }

      if (role !== 'admin' && userProfile.id) {
        query = query.eq('user_id', userProfile.id);
      }

      const filters = filtersRef.current;
      const queryFilters = buildDocumentTypeQueryFilters(filters);
      if (queryFilters && queryFilters.length > 0) {
        query = query.in('type', queryFilters);
      }

      // Coarse server filter: narrow to rows containing the most selective search
      // word across name / company / address / reference. Multi-word queries are
      // then refined on the client so every word must appear somewhere (in any
      // order) — e.g. "baker london" matches "12 Baker Street, London".
      const rawTerm = (searchTerm || '').trim();
      const tokens = rawTerm ? rawTerm.toLowerCase().split(/\s+/).filter(Boolean) : [];
      if (rawTerm) {
        const coarse = sanitizeSearchTerm(
          tokens.slice().sort((a, b) => b.length - a.length)[0] || rawTerm,
        );
        if (coarse) {
          const conditions = [
            `reference.ilike.%${coarse}%`,
            `customer_snapshot->>name.ilike.%${coarse}%`,
            `customer_snapshot->>company_name.ilike.%${coarse}%`,
            `customer_snapshot->>address.ilike.%${coarse}%`,
            `customer_snapshot->>postal_code.ilike.%${coarse}%`,
            `job_address->>address_line_1.ilike.%${coarse}%`,
            `job_address->>city.ilike.%${coarse}%`,
            `job_address->>postcode.ilike.%${coarse}%`,
          ];
          const num = numericPart(coarse);
          if (num !== null) conditions.push(`number.eq.${num}`);
          query = query.or(conditions.join(','));
        }
      }

      const result = await withQueryTimeout(query, 10000);
      if (!result) throw new Error('Query timed out');
      const { data, error } = result;
      if (error) throw error;

      const rows = ((data || []) as Document[])
        .filter((doc) => matchesDocumentFilters(doc, filters))
        .filter((doc) => documentMatchesTokens(doc, tokens));
      setDocuments(prev => append ? [...prev, ...rows] : rows);
      setHasMore((data || []).length === PAGE_SIZE);

      if (rows.length > 0) {
        const last = rows[rows.length - 1] as Document & {updated_at?: string};
        const {column} = sortConfigRef.current;
        cursorRef.current = (
          column === 'updated_at' && HAS_UPDATED_AT
            ? last.updated_at
            : last.created_at
        ) ?? null;
      }
    } catch (e) {
      console.error('useDocuments fetch error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [userProfile?.company_id, userProfile?.id, role]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    cursorRef.current = null;
    fetchPage(null, search.trim() || undefined);
  }, [fetchPage, search]);

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore || loading) return;
    setLoadingMore(true);
    fetchPage(cursorRef.current, search.trim() || undefined, true);
  }, [hasMore, loadingMore, loading, fetchPage, search]);

  // Debounced server-side search (waits 300ms for the user to stop typing).
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);

    searchTimerRef.current = setTimeout(() => {
      if (!userProfile?.company_id) return;
      setLoading(true);
      cursorRef.current = null;
      fetchPage(null, search.trim() || undefined);
    }, 300);

    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [search]);

  // Filter / sort changes refetch IMMEDIATELY with no debounce, and clear the
  // current list first so the user doesn't see stale rows (e.g. gas certs
  // briefly appearing when switching to the Invoices view) until the new
  // page lands.
  useEffect(() => {
    if (!userProfile?.company_id) return;
    setDocuments([]);
    setLoading(true);
    cursorRef.current = null;
    fetchPage(null, search.trim() || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.typeFilters?.join(','), sortKey]);

  // Initial fetch - fires when session AND profile are ready, skips + stops loading if not
  useEffect(() => {
    if (!session || !userProfile?.company_id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    cursorRef.current = null;
    fetchPage(null, search.trim() || undefined);
  }, [session, userProfile?.company_id]);

  const removeDocument = useCallback((docId: string) => {
    setDocuments(prev => prev.filter(d => d.id !== docId));
  }, []);

  return {
    documents,
    loading,
    refreshing,
    loadingMore,
    hasMore,
    search,
    setSearch,
    refresh,
    onRefresh: refresh,
    loadMore,
    removeDocument,
  };
}
