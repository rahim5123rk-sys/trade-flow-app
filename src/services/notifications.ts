// ============================================
// FILE: src/services/notifications.ts
// ============================================

import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from '../config/supabase';

const JOB_REMINDER_TYPE = 'job_reminder';
const INVOICE_OVERDUE_TYPE = 'invoice_overdue';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(
  userId: string
): Promise<string | null> {
  if (!Device.isDevice) {
    console.log('Push notifications require a physical device');
    return null;
  }

  const { status: existingStatus } =
    await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.log('Push notification permission denied');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
    });

    await Notifications.setNotificationChannelAsync('jobs', {
      name: 'Job Updates',
      description: 'Notifications about job assignments and status changes',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#2563EB',
    });
  }

  try {
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      (Constants as any).easConfig?.projectId;

    if (!projectId) {
      console.error('No projectId found. Make sure EAS is configured.');
      return null;
    }

    const { data: tokenData } = await Notifications.getExpoPushTokenAsync({
      projectId,
    });

    const token = tokenData;
    console.log('Push token registered');

    const { error } = await supabase
      .from('profiles')
      .update({ push_token: token })
      .eq('id', userId);

    if (error) {
      console.error('Failed to save push token:', error.message);
    }

    return token;
  } catch (e) {
    console.error('Error getting push token:', e);
    return null;
  }
}

export function setupNotificationListeners(
  onNotificationTapped: (data: Record<string, any>) => void
): () => void {
  const receivedSubscription =
    Notifications.addNotificationReceivedListener((notification) => {
      console.log('Notification received');
    });

  const responseSubscription =
    Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data;
      if (data) {
        onNotificationTapped(data);
      }
    });

  return () => {
    receivedSubscription.remove();
    responseSubscription.remove();
  };
}

async function ensureNotificationPermissions(): Promise<boolean> {
  if (!Device.isDevice) {
    return false;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  return finalStatus === 'granted';
}

export async function cancelScheduledJobReminders(jobId: string): Promise<void> {
  if (!jobId) return;

  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const matching = scheduled.filter((entry) => {
    const data = entry.content.data as Record<string, any> | undefined;
    return data?.type === JOB_REMINDER_TYPE && data?.jobId === jobId;
  });

  await Promise.all(
    matching.map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier))
  );
}

export async function scheduleJobReminders(
  jobId: string,
  jobTitle: string,
  scheduledDateMs: number,
  jobAddress?: string,
): Promise<void> {
  if (!jobId || !scheduledDateMs) return;

  const hasPermission = await ensureNotificationPermissions();
  if (!hasPermission) return;

  await cancelScheduledJobReminders(jobId);

  const jobDate = new Date(scheduledDateMs);
  const now = new Date();
  if (jobDate <= now) return;

  // Use address for display, fall back to job title
  const displayLabel = jobAddress?.trim() || jobTitle;

  const oneHourBefore = new Date(jobDate.getTime() - 60 * 60 * 1000);
  const fifteenMinBefore = new Date(jobDate.getTime() - 15 * 60 * 1000);

  if (oneHourBefore > now) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Job Reminder',
        body: `${displayLabel} starts in 1 hour`,
        data: {
          type: JOB_REMINDER_TYPE,
          jobId,
          reminder: 'one_hour',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: oneHourBefore,
      },
    });
  }

  if (fifteenMinBefore > now) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Job Starting Soon',
        body: `${displayLabel} starts in 15 minutes`,
        data: {
          type: JOB_REMINDER_TYPE,
          jobId,
          reminder: 'fifteen_min',
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: fifteenMinBefore,
      },
    });
  }

  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Job Starting Now',
      body: `${displayLabel} is scheduled now`,
      data: {
        type: JOB_REMINDER_TYPE,
        jobId,
        reminder: 'start_time',
      },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: jobDate,
    },
  });
}

// ─── Invoice overdue reminder (local, this device) ──────────────

/** Cancel any pending overdue reminder for a specific invoice. */
export async function cancelInvoiceOverdueReminder(documentId: string): Promise<void> {
  if (!documentId) return;
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const matching = scheduled.filter((entry) => {
    const data = entry.content.data as Record<string, any> | undefined;
    return data?.type === INVOICE_OVERDUE_TYPE && data?.documentId === documentId;
  });
  await Promise.all(
    matching.map((entry) => Notifications.cancelScheduledNotificationAsync(entry.identifier)),
  );
}

/**
 * Schedule a local notification for the day AFTER an invoice's due date, so the
 * engineer is reminded on this device once the payment period elapses. Re-runs
 * safely: it cancels any existing reminder for the invoice first. Pass a Paid
 * status (or a past/absent due date) to simply clear the reminder.
 */
export async function scheduleInvoiceOverdueReminder(params: {
  documentId: string;
  invoiceRef: string;
  customerName?: string;
  dueDateMs: number | null;
  isPaid?: boolean;
}): Promise<void> {
  const { documentId, invoiceRef, customerName, dueDateMs, isPaid } = params;
  if (!documentId) return;

  // Always clear the previous reminder before (maybe) rescheduling.
  await cancelInvoiceOverdueReminder(documentId);

  if (isPaid || !dueDateMs) return;

  const hasPermission = await ensureNotificationPermissions();
  if (!hasPermission) return;

  // Fire at 09:00 the day after the due date.
  const fireDate = new Date(dueDateMs);
  fireDate.setDate(fireDate.getDate() + 1);
  fireDate.setHours(9, 0, 0, 0);
  if (fireDate <= new Date()) return;

  const who = customerName?.trim() ? ` to ${customerName.trim()}` : '';
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Invoice overdue',
      body: `Invoice ${invoiceRef}${who} is now overdue.`,
      data: { type: INVOICE_OVERDUE_TYPE, documentId },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: fireDate,
    },
  });
}

export async function sendPushNotification(
  pushTokens: string[],
  title: string,
  body: string,
  data?: Record<string, any>
): Promise<void> {
  const validTokens = pushTokens.filter(
    (t) => t && t.startsWith('ExponentPushToken')
  );

  if (validTokens.length === 0) return;

  const messages = validTokens.map((token) => ({
    to: token,
    sound: 'default' as const,
    title,
    body,
    data: data || {},
    channelId: 'jobs',
  }));

  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });

    const result = await response.json();

    if (result.errors) {
      console.warn('Push notification errors:', result.errors);
    }
  } catch (e) {
    console.warn('Failed to send push notification:', e);
  }
}

export async function clearBadgeCount(): Promise<void> {
  await Notifications.setBadgeCountAsync(0);
}
// ─── Personal reminders (local, this device) ────────────────

const REMINDER_TYPE = 'reminder';

export type ReminderRepeatRule = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

/** Cancel the local notification currently armed for a reminder. */
export async function cancelReminderNotification(
  notificationId: string | null | undefined,
): Promise<void> {
  if (!notificationId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Already fired or cancelled elsewhere - nothing to undo.
  }
}

/**
 * Arm a local notification for a reminder and return its identifier so the
 * caller can store it and cancel/re-arm on edit.
 *
 * Returns null when there is nothing to schedule: no due date, permission
 * refused, or a one-off whose time has already passed. Repeating reminders are
 * still scheduled from a past due date — the calendar trigger just fires at the
 * next matching slot, which is what "repeats daily at 8am" should do.
 */
export async function scheduleReminderNotification(params: {
  reminderId: string;
  title: string;
  notes?: string | null;
  dueAt: string | Date | null | undefined;
  repeatRule?: ReminderRepeatRule;
}): Promise<string | null> {
  const { reminderId, title, notes, dueAt, repeatRule = 'none' } = params;
  if (!dueAt) return null;

  const due = dueAt instanceof Date ? dueAt : new Date(dueAt);
  if (Number.isNaN(due.getTime())) return null;

  const repeats = repeatRule !== 'none';
  if (!repeats && due.getTime() <= Date.now()) return null;

  const hasPermission = await ensureNotificationPermissions();
  if (!hasPermission) return null;

  const content = {
    title,
    body: notes?.trim() || 'Reminder',
    sound: 'default',
    data: { type: REMINDER_TYPE, reminderId },
  } as const;

  let trigger: Notifications.NotificationTriggerInput;
  switch (repeatRule) {
    case 'daily':
      trigger = {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: due.getHours(),
        minute: due.getMinutes(),
      };
      break;
    case 'weekly':
      trigger = {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        // expo-notifications weekdays are 1-7 starting Sunday; JS getDay() is 0-6.
        weekday: due.getDay() + 1,
        hour: due.getHours(),
        minute: due.getMinutes(),
      };
      break;
    case 'monthly':
      trigger = {
        type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
        day: due.getDate(),
        hour: due.getHours(),
        minute: due.getMinutes(),
      };
      break;
    case 'yearly':
      trigger = {
        type: Notifications.SchedulableTriggerInputTypes.YEARLY,
        // expo-notifications months are 0-indexed, matching Date#getMonth().
        month: due.getMonth(),
        day: due.getDate(),
        hour: due.getHours(),
        minute: due.getMinutes(),
      };
      break;
    default:
      trigger = {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: due,
      };
  }

  try {
    return await Notifications.scheduleNotificationAsync({ content, trigger });
  } catch (e) {
    console.warn('Failed to schedule reminder notification:', e);
    return null;
  }
}

/**
 * Cancel the old notification and arm a new one in a single step. Used on every
 * edit, and on completing/uncompleting a reminder.
 */
export async function rescheduleReminderNotification(params: {
  reminderId: string;
  title: string;
  notes?: string | null;
  dueAt: string | Date | null | undefined;
  repeatRule?: ReminderRepeatRule;
  previousNotificationId?: string | null;
}): Promise<string | null> {
  await cancelReminderNotification(params.previousNotificationId);
  return scheduleReminderNotification(params);
}
