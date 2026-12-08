import {Platform} from 'react-native';

/**
 * Colours for every <Switch> in the app.
 *
 * Toggles were unreadable in dark mode, in two different ways:
 *
 *  - Some hardcoded the light palette — `UI.surface.divider` (slate-200) for
 *    the off track with a '#f4f4f5' thumb. On a black background that is a
 *    near-white track under a near-white thumb: one white blob with no
 *    discernible state.
 *  - Others themed the track correctly but used `rgba(255,255,255,0.08)` for
 *    off, which is all but invisible on black, with a '#fff' thumb — a white
 *    dot floating with no visible track around it.
 *
 * The off track needs real contrast against the surface it sits on, and the
 * thumb needs contrast against the track in both states. The thumb stays light
 * because that is what an iOS switch looks like; it is the track that has to
 * carry the state.
 */
export function switchColors(isDark: boolean, accent?: string) {
  const onTrack = accent || (isDark ? '#3B82F6' : '#1D4ED8');

  return {
    trackColor: {
      // Light grey on white, mid grey on black — visible on both, and clearly
      // distinct from the accent used for "on".
      false: isDark ? 'rgba(255,255,255,0.26)' : '#CBD5E1',
      true: onTrack,
    },
    // Slightly off-white in dark mode so the thumb reads as a surface rather
    // than a glare spot.
    thumbColor: Platform.OS === 'android'
      ? (isDark ? '#F8FAFC' : '#FFFFFF')
      : undefined,
    // iOS paints the off-state background from this, not from trackColor.false.
    // Without it the off track stays the system default and all the above is
    // ignored on the platform most of these users are on.
    ios_backgroundColor: isDark ? 'rgba(255,255,255,0.26)' : '#CBD5E1',
  };
}
