import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../src/config/supabase';
import { useAuth } from '../src/context/AuthContext';
import {
  cancelReminderNotification,
  rescheduleReminderNotification,
  type ReminderRepeatRule,
} from '../src/services/notifications';
import { withQueryTimeout } from '../src/utils/withTimeout';

export interface Reminder {
  id: string;
  company_id: string;
  user_id: string;
  title: string;
  notes: string | null;
  due_at: string | null;
  repeat_rule: ReminderRepeatRule;
  completed_at: string | null;
  notification_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReminderDraft {
  title: string;
  notes?: string | null;
  dueAt?: Date | null;
  repeatRule?: ReminderRepeatRule;
}

/** Buckets the list is grouped into, mirroring how Apple's Reminders reads. */
export type ReminderBucket = 'overdue' | 'today' | 'upcoming' | 'someday';

export function bucketFor(reminder: Reminder, now = new Date()): ReminderBucket {
  if (!reminder.due_at) return 'someday';
  const due = new Date(reminder.due_at);
  if (Number.isNaN(due.getTime())) return 'someday';

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (due.getTime() < now.getTime()) return 'overdue';
  if (due.getTime() <= endOfToday.getTime()) return 'today';
  return 'upcoming';
}

export function useReminders() {
  const { userProfile, user } = useAuth();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const companyId = userProfile?.company_id ?? null;
  const userId = user?.id ?? null;

  const fetchReminders = useCallback(async () => {
    if (!companyId || !userId) return;
    try {
      setError(null);
      const query = supabase
        .from('reminders')
        .select('*')
        .eq('company_id', companyId)
        .eq('user_id', userId)
        // Undated reminders sort last; the screen groups them separately anyway.
        .order('due_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });

      const result = await withQueryTimeout(query, 10000);
      if (!result) throw new Error('Query timed out');
      const { data, error: queryError } = result;
      if (queryError) throw queryError;

      setReminders((data || []) as Reminder[]);
    } catch (e: any) {
      console.error('useReminders fetch error:', e);
      setError(e?.message || 'Could not load reminders.');
    } finally {
      setLoading(false);
    }
  }, [companyId, userId]);

  useEffect(() => {
    if (!companyId || !userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchReminders();
  }, [companyId, userId, fetchReminders]);

  const createReminder = useCallback(
    async (draft: ReminderDraft): Promise<Reminder | null> => {
      if (!companyId || !userId) return null;

      const { data, error: insertError } = await supabase
        .from('reminders')
        .insert({
          company_id: companyId,
          user_id: userId,
          title: draft.title.trim(),
          notes: draft.notes?.trim() || null,
          due_at: draft.dueAt ? draft.dueAt.toISOString() : null,
          repeat_rule: draft.repeatRule ?? 'none',
        })
        .select()
        .single();

      if (insertError) throw insertError;
      const row = data as Reminder;

      // Arm the notification only once the row exists, so its id can be carried
      // in the payload and the tap can open the right reminder.
      const notificationId = await rescheduleReminderNotification({
        reminderId: row.id,
        title: row.title,
        notes: row.notes,
        dueAt: row.due_at,
        repeatRule: row.repeat_rule,
      });

      if (notificationId) {
        await supabase
          .from('reminders')
          .update({ notification_id: notificationId })
          .eq('id', row.id);
        row.notification_id = notificationId;
      }

      setReminders((prev) => [row, ...prev]);
      return row;
    },
    [companyId, userId],
  );

  const updateReminder = useCallback(
    async (id: string, draft: ReminderDraft): Promise<void> => {
      const existing = reminders.find((r) => r.id === id);

      const notificationId = await rescheduleReminderNotification({
        reminderId: id,
        title: draft.title.trim(),
        notes: draft.notes,
        dueAt: draft.dueAt ?? null,
        repeatRule: draft.repeatRule ?? 'none',
        previousNotificationId: existing?.notification_id,
      });

      const patch = {
        title: draft.title.trim(),
        notes: draft.notes?.trim() || null,
        due_at: draft.dueAt ? draft.dueAt.toISOString() : null,
        repeat_rule: draft.repeatRule ?? 'none',
        notification_id: notificationId,
      };

      const { error: updateError } = await supabase
        .from('reminders')
        .update(patch)
        .eq('id', id);
      if (updateError) throw updateError;

      setReminders((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } as Reminder : r)),
      );
    },
    [reminders],
  );

  const toggleComplete = useCallback(
    async (id: string): Promise<void> => {
      const existing = reminders.find((r) => r.id === id);
      if (!existing) return;
      const nowCompleted = !existing.completed_at;

      // A completed reminder shouldn't keep buzzing; re-opening one re-arms it.
      let notificationId: string | null = existing.notification_id;
      if (nowCompleted) {
        await cancelReminderNotification(existing.notification_id);
        notificationId = null;
      } else {
        notificationId = await rescheduleReminderNotification({
          reminderId: id,
          title: existing.title,
          notes: existing.notes,
          dueAt: existing.due_at,
          repeatRule: existing.repeat_rule,
          previousNotificationId: existing.notification_id,
        });
      }

      const patch = {
        completed_at: nowCompleted ? new Date().toISOString() : null,
        notification_id: notificationId,
      };

      const { error: updateError } = await supabase
        .from('reminders')
        .update(patch)
        .eq('id', id);
      if (updateError) throw updateError;

      setReminders((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      );
    },
    [reminders],
  );

  const deleteReminder = useCallback(
    async (id: string): Promise<void> => {
      const existing = reminders.find((r) => r.id === id);
      await cancelReminderNotification(existing?.notification_id);

      const { error: deleteError } = await supabase
        .from('reminders')
        .delete()
        .eq('id', id);
      if (deleteError) throw deleteError;

      setReminders((prev) => prev.filter((r) => r.id !== id));
    },
    [reminders],
  );

  return {
    reminders,
    loading,
    error,
    refresh: fetchReminders,
    createReminder,
    updateReminder,
    toggleComplete,
    deleteReminder,
  };
}
