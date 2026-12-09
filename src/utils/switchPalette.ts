// Track colours for every <Switch> in the app.
//
// Pure, and separate from switchColors.ts, which imports Platform from
// react-native in order to set the Android thumb. That import makes the module
// unloadable by the test runner, and these colours are the part that has
// repeatedly been wrong, so they live where they can be asserted.
//
// Toggles have been unreadable in dark mode three times, each from a different
// cause:
//
//  - the off track hardcoded to the light palette — UI.surface.divider
//    (slate-200) under a '#f4f4f5' thumb: on black, one white blob with no
//    discernible state.
//  - the off track at rgba(255,255,255,0.08) — all but invisible on black,
//    leaving a white thumb floating with no track around it.
//  - the on track set from theme.brand.primary, which the dark theme defines as
//    white: a white track under a white thumb, so switched on and switched off
//    looked identical. That is the "white on white" toggle.
//
// One rule behind all three: both states must differ from each other and from
// the surface behind them.

/** The off track, which also has to be handed to iOS separately. */
const OFF_TRACK = {
  // Mid grey on black, light grey on white — visible on both, and clearly
  // distinct from the accent used for "on".
  dark: 'rgba(255,255,255,0.26)',
  light: '#CBD5E1',
};

const ON_TRACK = {dark: '#3B82F6', light: '#1D4ED8'};

/**
 * Near-white is refused as an "on" colour.
 *
 * Every call site passed theme.brand.primary, which is the obvious token to
 * reach for — and in the dark theme that token is white (constants/theme.ts
 * sets the dark palette's brand.primary to D.white, because white is the dark
 * theme's accent for text and buttons). Guarded here rather than only at the
 * call sites, because the next person to add a Switch will reach for the same
 * token.
 */
export function isNearWhite(color: string): boolean {
  const value = color.trim().toLowerCase();
  if (value === 'white' || value === 'transparent') return true;
  const hex = value.replace(/^#/, '');
  const full = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/.test(full)) return false;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
  // Rec. 601 luma; 0.82 catches white and the off-whites beside it while
  // leaving every usable accent through.
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.82;
}

export function switchTrackColors(isDark: boolean, accent?: string) {
  const fallback = isDark ? ON_TRACK.dark : ON_TRACK.light;
  const offTrack = isDark ? OFF_TRACK.dark : OFF_TRACK.light;

  return {
    trackColor: {
      false: offTrack,
      true: accent && !isNearWhite(accent) ? accent : fallback,
    },
    // iOS paints the off-state background from this, not from
    // trackColor.false. Without it the off track keeps the system default and
    // everything above is ignored on the platform these users are on.
    ios_backgroundColor: offTrack,
  };
}
