import {useCallback, useEffect, useState} from 'react';
import {supabase} from '../src/config/supabase';
import {useAuth} from '../src/context/AuthContext';
import type {PartStatus} from './useJobParts';
import {useRealtimeTable} from './useRealtime';

export interface PartToOrder {
  id: string;
  job_id: string;
  name: string;
  quantity: number;
  status: PartStatus;
  job_title: string;
  job_address: string;
  scheduled_date: number;
}

const SEVEN_DAYS_MS = 7 * 86_400_000;

export function usePartsToOrder() {
  const {userProfile, user} = useAuth();
  const [parts, setParts] = useState<PartToOrder[]>([]);
  const [loading, setLoading] = useState(true);

  const isAdmin = userProfile?.role === 'admin';

  const fetchParts = useCallback(async () => {
    if (!userProfile?.company_id) {
      setLoading(false);
      return;
    }

    try {
      const now = Date.now();
      const horizon = now + SEVEN_DAYS_MS;

      let jobsQuery = supabase
        .from('jobs')
        .select('id, title, customer_snapshot, scheduled_date, assigned_to')
        .eq('company_id', userProfile.company_id)
        .neq('status', 'cancelled')
        .neq('status', 'complete')
        .neq('status', 'paid')
        .gte('scheduled_date', now)
        .lte('scheduled_date', horizon);

      if (!isAdmin && user?.id) {
        jobsQuery = jobsQuery.contains('assigned_to', [user.id]);
      }

      const {data: jobs, error: jobsError} = await jobsQuery;
      if (jobsError) throw jobsError;
      if (!jobs || jobs.length === 0) {
        setParts([]);
        return;
      }

      const jobIds = jobs.map((j: any) => j.id);
      const {data: partsRows, error: partsError} = await supabase
        .from('job_parts')
        .select('id, job_id, name, quantity, status')
        .eq('company_id', userProfile.company_id)
        .eq('status', 'needed')
        .in('job_id', jobIds);

      if (partsError) throw partsError;

      const jobMap = new Map<string, any>(jobs.map((j: any) => [j.id, j]));
      const merged: PartToOrder[] = (partsRows ?? []).map((p: any) => {
        const job = jobMap.get(p.job_id);
        const snapshot = job?.customer_snapshot;
        const address = snapshot?.address?.split(',')[0]?.trim() || snapshot?.name || 'Unknown location';
        return {
          id: p.id,
          job_id: p.job_id,
          name: p.name,
          quantity: p.quantity,
          status: p.status,
          job_title: job?.title ?? 'Job',
          job_address: address,
          scheduled_date: job?.scheduled_date ?? 0,
        };
      }).sort((a, b) => a.scheduled_date - b.scheduled_date);

      setParts(merged);
    } catch (e) {
      console.error('usePartsToOrder error:', e);
    } finally {
      setLoading(false);
    }
  }, [userProfile?.company_id, user?.id, isAdmin]);

  useEffect(() => {
    fetchParts();
  }, [fetchParts]);

  // Live-update when parts are added, edited or removed on any job in this company.
  useRealtimeTable(
    'job_parts',
    userProfile?.company_id ? `company_id=eq.${userProfile.company_id}` : undefined,
    fetchParts,
  );

  const markOrdered = useCallback(async (partId: string) => {
    setParts((prev) => prev.filter((p) => p.id !== partId));
    try {
      const {error} = await supabase
        .from('job_parts')
        .update({status: 'ordered', updated_at: new Date().toISOString()})
        .eq('id', partId);
      if (error) throw error;
    } catch (e) {
      console.error('markOrdered error:', e);
      fetchParts();
    }
  }, [fetchParts]);

  return {parts, loading, refresh: fetchParts, markOrdered};
}
