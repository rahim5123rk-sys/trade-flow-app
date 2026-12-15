import {useCallback, useEffect, useState} from 'react';
import {supabase} from '../src/config/supabase';
import {useAuth} from '../src/context/AuthContext';
import {
  computeDocumentStats, EMPTY_STATS, type DocumentStats, type StatsDocument,
} from '../src/utils/documentStats';

/**
 * Totals across every document, not the page that happens to be on screen.
 *
 * The documents list pages fifty at a time, and the stat tiles were summing
 * that list — so Revenue showed the first page's worth and climbed as the
 * engineer scrolled. This asks the database for everything, in chunks, and
 * totals the lot.
 *
 * Only the columns the arithmetic needs are selected. The payload column is
 * the heavy one and is fetched because `isGasFormDocument` reads it to tell a
 * gas form from an invoice, which no other column reliably does.
 */

// PostgREST caps a single response (commonly at 1000 rows), and the cap is
// silent — you get a short list, not an error. So the fetch pages until a
// chunk comes back short, which is the only reliable end-of-list signal.
const CHUNK = 1000;
// A ceiling so a runaway company cannot pin the app fetching forever. Twenty
// thousand documents is far beyond any plausible gas engineering business.
const MAX_CHUNKS = 20;

const SELECT = 'type, status, reference, created_at, total, payment_info';

export function useDocumentStats(refreshToken?: unknown) {
  const {userProfile} = useAuth();
  const companyId = userProfile?.company_id;
  const [stats, setStats] = useState<DocumentStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) {
      setStats(EMPTY_STATS);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const rows: StatsDocument[] = [];
      let hitCeiling = false;

      for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
        const from = chunk * CHUNK;
        const {data, error} = await supabase
          .from('documents')
          .select(SELECT)
          .eq('company_id', companyId)
          .range(from, from + CHUNK - 1);

        if (error) throw error;
        const batch = (data ?? []) as StatsDocument[];
        rows.push(...batch);

        if (batch.length < CHUNK) break;
        if (chunk === MAX_CHUNKS - 1) hitCeiling = true;
      }

      setStats(computeDocumentStats(rows));
      setTruncated(hitCeiling);
    } catch (e) {
      console.error('Error loading document stats:', e);
      // Leave the previous figures up rather than flashing zeros — a revenue
      // tile that drops to nothing on a dropped connection reads as lost work.
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    load();
  }, [load, refreshToken]);

  return {stats, loading, truncated, reload: load};
}
