import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCO2FromO2, isInitialisingReading} from '../src/utils/combustion';
import {parseBatteryLevel} from '../src/utils/bleParsing';

// ─── The 11.7% CO2 report ──────────────────────────────────────────

test('an O2 of zero really does yield 11.7% CO2 — the reported number', () => {
  // Not a display bug: CO2max x (1 - 0/20.9) = 11.7 for natural gas. The
  // analyser publishes zeroes before its sensors are live, so this is the
  // theoretical ceiling being shown as if it were a measurement.
  assert.equal(calculateCO2FromO2(0, 'Natural Gas'), 11.7);
});

test('an all-zero frame is treated as initialising', () => {
  assert.equal(
    isInitialisingReading({o2: 0, co: 0, flueTemp: 0, ambientTemp: 0}),
    true,
  );
});

test('a null or absent reading is initialising', () => {
  assert.equal(isInitialisingReading(null), true);
  assert.equal(isInitialisingReading(undefined), true);
  assert.equal(isInitialisingReading({o2: null}), true);
  assert.equal(isInitialisingReading({}), true);
});

test('a non-finite O2 is initialising', () => {
  assert.equal(isInitialisingReading({o2: NaN}), true);
});

test('a live analyser in fresh air is NOT initialising', () => {
  // ~20.9% O2 is what a working sensor reads in ambient air.
  assert.equal(
    isInitialisingReading({o2: 20.9, co: 0, flueTemp: 16.2, ambientTemp: 15.4}),
    false,
  );
});

test('a genuinely low O2 in a flue is NOT initialising', () => {
  // The important case: a well-combusting appliance really can read low O2.
  // Judging on O2 alone would have hidden real readings.
  assert.equal(
    isInitialisingReading({o2: 0, co: 24, flueTemp: 180, ambientTemp: 19}),
    false,
    'CO and flue temp prove the analyser is measuring',
  );
  assert.equal(
    isInitialisingReading({o2: 2.1, co: 0, flueTemp: 0, ambientTemp: 0}),
    false,
    'a real O2 value alone is enough',
  );
});

test('a frame carrying only flue temperature is already measuring', () => {
  assert.equal(
    isInitialisingReading({o2: 0, co: 0, flueTemp: 120, ambientTemp: 0}),
    false,
  );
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
