// Thin, crash-safe wrappers around expo-haptics. Haptics are a
// nice-to-have; never let a missing engine throw into the UI.
import * as Haptics from 'expo-haptics';

export function hapticLight() {
  try {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  } catch {
    /* no-op */
  }
}

export function hapticSuccess() {
  try {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } catch {
    /* no-op */
  }
}

export function hapticSelection() {
  try {
    Haptics.selectionAsync();
  } catch {
    /* no-op */
  }
}
