import {router} from 'expo-router';
import {Alert} from 'react-native';
import {describeError} from './networkErrors';

/**
 * One way to report a failed action to the user.
 *
 * Replaces the `Alert.alert('Error', e.message || 'Failed to X.')` pattern,
 * which showed fetch's internal wording — or nothing at all — whenever the
 * phone had no signal. A connection problem now says so, and offers the
 * Offline Mode switch instead of leaving the engineer to guess.
 *
 * `action` describes the attempt in lower case with no trailing full stop:
 * "save this invoice", "send that email".
 */
export function alertError(error: unknown, action: string): void {
  const notice = describeError(error, action);

  if (!notice.suggestOffline) {
    Alert.alert(notice.title, notice.message);
    return;
  }

  Alert.alert(
    notice.title,
    `${notice.message}\n\nOffline Mode lets you carry on filling in forms and syncs them once you're back in signal.`,
    [
      {text: 'OK', style: 'cancel'},
      {text: 'Offline Mode', onPress: () => router.push('/(app)/settings' as any)},
    ],
  );
}
