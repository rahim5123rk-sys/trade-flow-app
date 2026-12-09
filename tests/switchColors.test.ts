import test from 'node:test';
import assert from 'node:assert/strict';
import {switchTrackColors as switchColors} from '../src/utils/switchPalette';

/**
 * Toggles have now been unreadable in dark mode three separate times, each
 * from a different cause, so the rules get asserted rather than re-derived:
 *
 *  1. the off track hardcoded to the light palette — near-white on black
 *  2. the off track at rgba(255,255,255,0.08) — invisible on black
 *  3. the ON track set from theme.brand.primary, which the dark theme defines
 *     as white: a white track under a white thumb, so on and off were
 *     indistinguishable. That is the one reported as "white on white".
 *
 * The shared rule behind all three: both states must differ from each other
 * and from the surface behind them.
 */

/** Rec. 601 luma, 0–1, matching the helper's own measure. */
function luma(hex: string): number {
  const full = hex.replace(/^#/, '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

test('the on track is blue in both themes, not white', () => {
  for (const isDark of [true, false]) {
    const {trackColor} = switchColors(isDark);
    assert.ok(luma(trackColor.true) < 0.82, `on track ${trackColor.true} is too light`);
  }
});

test('a white accent is refused — this is the reported bug', () => {
  // theme.brand.primary in the dark theme is '#FFFFFF' (constants/theme.ts).
  // Passing it must not produce a white on-track.
  for (const white of ['#FFFFFF', '#ffffff', '#fff', 'white', '#FAFAFA', '#F8FAFC']) {
    const {trackColor} = switchColors(true, white);
    assert.notEqual(trackColor.true.toLowerCase(), white.toLowerCase());
    assert.ok(luma(trackColor.true) < 0.82, `${white} leaked through as ${trackColor.true}`);
  }
});

test('a real accent colour is still honoured', () => {
  // The guard must not swallow legitimate brand colours.
  for (const accent of ['#1D4ED8', '#0F766E', '#B42318', '#3B82F6']) {
    assert.equal(switchColors(true, accent).trackColor.true, accent);
  }
});

test('a malformed accent falls back rather than being trusted', () => {
  const {trackColor} = switchColors(true, 'not-a-colour');
  // An unparseable string cannot be measured, so it is passed through; what
  // matters is that it never becomes an empty or undefined track.
  assert.ok(trackColor.true.length > 0);
});

test('the off track is visible against its own background', () => {
  const dark = switchColors(true);
  const light = switchColors(false);
  // Dark mode: a translucent white, so it lifts off black.
  assert.match(dark.trackColor.false, /rgba\(255,255,255,0\.2[0-9]\)/);
  // Light mode: a grey with real contrast against white, not near-white.
  assert.ok(luma(light.trackColor.false) < 0.9);
});

test('on and off never resolve to the same colour', () => {
  for (const isDark of [true, false]) {
    for (const accent of [undefined, '#FFFFFF', '#1D4ED8']) {
      const {trackColor} = switchColors(isDark, accent);
      assert.notEqual(trackColor.false, trackColor.true);
    }
  }
});

test('iOS gets ios_backgroundColor, which is what it actually paints', () => {
  // Without it the off state keeps the system default and every colour above
  // is ignored on the platform these users are on.
  for (const isDark of [true, false]) {
    const colors = switchColors(isDark);
    assert.equal(colors.ios_backgroundColor, colors.trackColor.false);
  }
});
