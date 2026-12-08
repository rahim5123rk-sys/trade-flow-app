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
