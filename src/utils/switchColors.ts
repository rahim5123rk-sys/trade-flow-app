import {Platform} from 'react-native';
import {switchTrackColors} from './switchPalette';

/**
 * Props for every <Switch> in the app.
 *
 * The track colours, and the three separate ways they have been wrong, live in
 * switchPalette.ts — pure, so they can be tested. This adds the one thing that
 * needs to know what platform it is on: the Android thumb, which iOS supplies
 * for itself.
 */
export function switchColors(isDark: boolean, accent?: string) {
  return {
    ...switchTrackColors(isDark, accent),
    // Slightly off-white in dark mode so the thumb reads as a surface rather
    // than a glare spot. iOS ignores thumbColor, hence undefined there.
    thumbColor: Platform.OS === 'android'
      ? (isDark ? '#F8FAFC' : '#FFFFFF')
      : undefined,
  };
}
