/**
 * Pure parsers for BLE characteristic values.
 *
 * Separate from tpiBluetooth.ts because that module imports
 * react-native-ble-plx, a native module which cannot load under the node test
 * runner. Keeping the parsing here is what makes it testable — and this is
 * parsing that was silently wrong for a long time, so it needs to be.
 */

/**
 * Parse a Battery Level characteristic value.
 *
 * Per the Bluetooth SIG, 0x2A19 is a single uint8 percentage — NOT ASCII. The
 * old code ran the value through decodeBase64Value and then parseInt, so a
 * battery of 85 decoded to the character 'U' and parsed as NaN. Anything below
 * 0x20 is not printable either, in which case decodeBase64Value returned a hex
 * dump instead of a number. The level never once parsed.
 *
 * A single byte is read per spec. Some firmware reports ASCII instead ("85"),
 * which is only distinguishable by length: one character is always a raw byte,
 * because a lone ASCII digit and a raw byte of the same code point cannot be
 * told apart.
 */
export function parseBatteryLevel(decoded: string | null | undefined): number | null {
  if (!decoded || decoded.length === 0) return null;

  if (decoded.length === 1) {
    const level = decoded.charCodeAt(0);
    return level >= 0 && level <= 100 ? level : null;
  }

  const ascii = parseInt(decoded.trim(), 10);
  return Number.isFinite(ascii) && ascii >= 0 && ascii <= 100 ? ascii : null;
}

/**
 * Parse a reading characteristic into a number.
 *
 * The DC710 reports status in words on the reading characteristics themselves.
 * While the O2 cell warms up — about 21 seconds from power-on, measured on a
 * DC710-846 — both O2 and CO return the literal string "Initializing - 0".
 *
 * This used to end with a "extract a number from mixed content" fallback:
 *
 *     const numMatch = trimmed.match(/-?[\d.]+/);
 *
 * which pulled the trailing 0 out of "Initializing - 0" and returned it as a
 * real measurement. O2 then read 0%, and since CO2 is derived as
 * CO2max x (1 - O2/20.9) the app displayed 11.7% — CO2max for natural gas, the
 * theoretical ceiling — as though the analyser had measured it.
 *
 * Any value carrying letters is a status message, not a measurement, so it
 * returns null. Digit extraction is kept for genuinely numeric content that
 * arrives with punctuation or a unit suffix, where there are no letters to
 * mistake for a status word.
 */
export function parseCharacteristicValue(
  _readingKey: string,
  base64Value: string,
): number | null {
  try {
    const decoded = atob(base64Value);
    const trimmed = decoded.trim();

    // "nan" when a value is unavailable, e.g. efficiency with the pump off.
    if (trimmed.toLowerCase() === 'nan' || trimmed.toLowerCase() === 'inf') {
      return null;
    }

    // A status word, not a reading: "Initializing - 0", "Warming up", "Err".
    if (/[a-z]/i.test(trimmed)) {
      return null;
    }

    const numValue = parseFloat(trimmed);
    if (isFinite(numValue)) {
      return Math.round(numValue * 100) / 100;
    }

    // Letter-free but not a bare number, e.g. "21.0%".
    const numMatch = trimmed.match(/-?[\d.]+/);
    if (numMatch) {
      const extracted = parseFloat(numMatch[0]);
      if (isFinite(extracted)) {
        return Math.round(extracted * 100) / 100;
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Words the DC710 puts on a reading characteristic while a sensor is not yet
 * measuring. Captured from a DC710-846: O2 and CO both return
 * "Initializing - 0" for about 21 seconds after a cold power-on, and not at
 * all when the instrument is already warm.
 */
const WARMING_UP_PATTERN = /initiali[sz]|warm|purg/i;

export interface ClassifiedReading {
  /** The measurement, when the value is one. */
  value: number | null;
  /** The device's own words, when it sent words instead of a number. */
  statusText: string | null;
  /** True only when the text positively says a sensor is not ready yet. */
  warmingUp: boolean;
}

/**
 * Classify a reading characteristic without discarding what the device said.
 *
 * parseCharacteristicValue answers "is this a number", which is all the form
 * fields need. This keeps the text as well, because the difference between
 * "the device told us it is warming up" and "we did not get a usable value"
 * decides whether it is safe to block a control.
 *
 * Blocking on a missing value would be wrong: a faulty cell that never reports
 * would disable the pump indefinitely with no way out. Blocking on the
 * device's own statement cannot do that — when the statement stops, the block
 * stops, and an already-warm analyser never makes the statement at all.
 */
export function classifyReadingValue(base64Value: string): ClassifiedReading {
  const value = parseCharacteristicValue('', base64Value);
  if (value !== null) {
    return {value, statusText: null, warmingUp: false};
  }

  let text = '';
  try {
    text = atob(base64Value).trim();
  } catch {
    return {value: null, statusText: null, warmingUp: false};
  }

  // "nan" means this particular value is unavailable — efficiency with the
  // pump off, for instance. That is not a warm-up.
  const lowered = text.toLowerCase();
  if (!text || lowered === 'nan' || lowered === 'inf') {
    return {value: null, statusText: null, warmingUp: false};
  }

  return {
    value: null,
    statusText: text,
    warmingUp: WARMING_UP_PATTERN.test(text),
  };
}
