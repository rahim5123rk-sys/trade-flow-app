import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCO2FromO2, isO2SensorLive} from '../src/utils/combustion';
import {parseBatteryLevel} from '../src/utils/bleParsing';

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
