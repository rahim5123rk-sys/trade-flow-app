import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCO2FromO2, isO2SensorLive} from '../src/utils/combustion';
import {classifyReadingValue, parseBatteryLevel, parseCharacteristicValue} from '../src/utils/bleParsing';

// ─── The 11.7% CO2 report ──────────────────────────────────────────

test('an O2 of zero really does yield 11.7% CO2 — the reported number', () => {
  // Not a display bug: CO2max x (1 - 0/20.9) = 11.7 for natural gas. The cell
  // publishes 0 before it is live, so the theoretical ceiling was shown as
  // though it were a measurement.
  assert.equal(calculateCO2FromO2(0, 'Natural Gas'), 11.7);
});

test('O2 reading 20.9 in fresh air gives 0% CO2, which is correct', () => {
  // "then it goes to 0" is the analyser working, not a second bug.
  assert.equal(calculateCO2FromO2(20.9, 'Natural Gas'), 0);
});

test('a warming-up cell is not live', () => {
  assert.equal(isO2SensorLive(0), false);
  assert.equal(isO2SensorLive(0.0), false);
  assert.equal(isO2SensorLive(null), false);
  assert.equal(isO2SensorLive(undefined), false);
  assert.equal(isO2SensorLive(NaN), false);
});

test('a warming-up frame still carrying live temperatures is not live', () => {
  // The case the first attempt missed. Only the electrochemical O2 cell warms
  // up; the thermistors report real temperatures from the moment it connects,
  // so requiring the whole frame to be blank never matched.
  const warmingUp = {o2: 0, co: 0, flueTemp: 16.17, ambientTemp: 15.39};
  assert.equal(isO2SensorLive(warmingUp.o2), false,
    'live temperatures must not imply a live O2 cell');
});

test('a cell reading fresh air is live', () => {
  assert.equal(isO2SensorLive(20.9), true);
});

test('a real flue reading is live', () => {
  // A gas appliance runs about 2-9% O2. These are measurements.
  assert.equal(isO2SensorLive(2.1), true);
  assert.equal(isO2SensorLive(9), true);
  assert.equal(isO2SensorLive(0.5), true, 'the threshold itself counts as live');
});

test('below the threshold is treated as not live', () => {
  // 0% O2 is perfect stoichiometry, which no real appliance reaches.
  assert.equal(isO2SensorLive(0.4), false);
});

// ─── Battery level parsing ─────────────────────────────────────────

test('a single raw byte is read as a percentage, per the BLE spec', () => {
  // 85% arrives as one byte, 0x55, which is the character 'U'. The old code
  // ran parseInt('U') and got NaN, so the level never appeared.
  assert.equal(parseBatteryLevel('U'), 85);
  assert.equal(parseBatteryLevel(String.fromCharCode(100)), 100);
  assert.equal(parseBatteryLevel(String.fromCharCode(0)), 0);
  assert.equal(parseBatteryLevel(String.fromCharCode(7)), 7);
});

test('a byte above 100 is rejected rather than shown as a percentage', () => {
  assert.equal(parseBatteryLevel(String.fromCharCode(200)), null);
});

test('firmware reporting ASCII is also handled', () => {
  assert.equal(parseBatteryLevel('85'), 85);
  assert.equal(parseBatteryLevel(' 42 '), 42);
  assert.equal(parseBatteryLevel('100'), 100);
});

test('an out-of-range ASCII value is rejected', () => {
  assert.equal(parseBatteryLevel('255'), null);
});

test('empty and junk values yield null, not NaN', () => {
  assert.equal(parseBatteryLevel(''), null);
  assert.equal(parseBatteryLevel(null), null);
  assert.equal(parseBatteryLevel(undefined), null);
  assert.equal(parseBatteryLevel('not a number'), null);
});

// ─── Reading characteristics that carry status words ───────────────
// Captured from a DC710-846 over Bluetooth from this machine: for the first
// ~21 seconds after power-on, O2 and CO both return the literal string
// "Initializing - 0", then O2 switches to "21.0".

const b64 = (s: string) => Buffer.from(s, 'ascii').toString('base64');

test('the warm-up string is not a reading', () => {
  // The bug: a mixed-content fallback matched /-?[\d.]+/ against
  // "Initializing - 0", pulled out the trailing 0, and returned it as a real
  // 0% O2 — which rendered as CO2 11.7%, CO2max for natural gas.
  assert.equal(parseCharacteristicValue('o2', b64('Initializing - 0')), null);
  assert.equal(parseCharacteristicValue('co', b64('Initializing - 0')), null);
});

test('a real reading still parses', () => {
  assert.equal(parseCharacteristicValue('o2', b64('21.0')), 21);
  assert.equal(parseCharacteristicValue('o2', b64('20.9')), 20.9);
  assert.equal(parseCharacteristicValue('flueTemp', b64('13.3')), 13.3);
  assert.equal(parseCharacteristicValue('ambientTemp', b64('14.0')), 14);
  assert.equal(parseCharacteristicValue('co', b64('0.0')), 0);
});

test('a genuine zero reading is kept', () => {
  // Distinct from the warm-up case: a bare "0" is a measurement.
  assert.equal(parseCharacteristicValue('co', b64('0')), 0);
});

test('nan and inf stay unavailable', () => {
  assert.equal(parseCharacteristicValue('efficiency', b64('nan')), null);
  assert.equal(parseCharacteristicValue('efficiency', b64('inf')), null);
});

test('any other status word is rejected rather than mined for digits', () => {
  assert.equal(parseCharacteristicValue('o2', b64('Warming up 12')), null);
  assert.equal(parseCharacteristicValue('o2', b64('Err 3')), null);
  assert.equal(parseCharacteristicValue('o2', b64('Cal due 2027')), null);
});

test('letter-free values with punctuation are still parsed', () => {
  // Why digit extraction is kept: no letters means nothing to mistake for a
  // status word.
  assert.equal(parseCharacteristicValue('o2', b64('21.0%')), 21);
  assert.equal(parseCharacteristicValue('flueTemp', b64('-4.5')), -4.5);
});

test('empty and malformed values give null', () => {
  assert.equal(parseCharacteristicValue('o2', b64('')), null);
  assert.equal(parseCharacteristicValue('o2', b64('   ')), null);
  assert.equal(parseCharacteristicValue('o2', 'not base64 !!'), null);
});

// ─── Positive evidence of warm-up, not absence of a reading ────────

test('the device statement is recognised as warming up', () => {
  const c = classifyReadingValue(b64('Initializing - 0'));
  assert.equal(c.value, null);
  assert.equal(c.statusText, 'Initializing - 0');
  assert.equal(c.warmingUp, true);
});

test('a real reading is not warming up and carries no status text', () => {
  const c = classifyReadingValue(b64('21.0'));
  assert.equal(c.value, 21);
  assert.equal(c.statusText, null);
  assert.equal(c.warmingUp, false);
});

test('an unavailable value is NOT treated as warming up', () => {
  // This is the distinction that prevents a lock-out: "nan" means this value
  // is unavailable, not that the instrument is initialising.
  const c = classifyReadingValue(b64('nan'));
  assert.equal(c.warmingUp, false);
  assert.equal(c.statusText, null);
});

test('an unreadable or empty value is NOT treated as warming up', () => {
  assert.equal(classifyReadingValue(b64('')).warmingUp, false);
  assert.equal(classifyReadingValue('not base64 !!').warmingUp, false);
});

test('an unrecognised status word is reported but does not block', () => {
  // A fault code must not be mistaken for warm-up, or the pump would stay
  // disabled with no way out.
  const c = classifyReadingValue(b64('Err 3'));
  assert.equal(c.statusText, 'Err 3');
  assert.equal(c.warmingUp, false);
});

test('other warm-up wordings are covered', () => {
  assert.equal(classifyReadingValue(b64('Initialising')).warmingUp, true);
  assert.equal(classifyReadingValue(b64('Warming up')).warmingUp, true);
  assert.equal(classifyReadingValue(b64('Purging')).warmingUp, true);
});
