import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessTightnessTest,
  calculateInstallationVolume,
  permissibleDropFor,
  type TightnessTables,
  type TightnessTestInput,
} from '../src/utils/tightnessTest';

/**
 * The Edition 4 decision logic.
 *
 * These test the PROCEDURE, which is specified in Gas Safe Register ISU 133
 * (Edition 2, 15 April 2026) and encoded in the module. The figures below are
 * FIXTURES chosen to make the branches legible — they are deliberately round
 * numbers and must not be mistaken for the standard's own tables, which have
 * to come from IGEM/UP/1B Edition 4 itself.
 *
 * The single most important assertion in this file is that a drop within
 * permissible limits is NOT a pass. Under Edition 3 it was. Under Edition 4
 * the appliances must be isolated and the test repeated on pipework only, and
 * an engineer working from the old rules stops one step early — which is
 * exactly the step that catches a leaking pipe.
 */
const TABLES: TightnessTables = {
  source: 'TEST FIXTURE — not the standard',
  testPressureMbar: {natural_gas: 20, lpg: 45, lpg_air: 20},
  meterVolume: {U6: 0.01, G4: 0.005},
  pipeVolumePerMetre: {copper_15: 0.0001, copper_22: 0.0003, copper_28: 0.0005},
  permissibleLimits: {
    natural_gas: [
      {ivFrom: 0, ivTo: 0.02, maxDropMbar: 4},
      {ivFrom: 0.02, ivTo: 0.05, maxDropMbar: 2},
      {ivFrom: 0.05, ivTo: null, maxDropMbar: 1},
    ],
    lpg: [{ivFrom: 0, ivTo: 0.02, maxDropMbar: 1}],
    lpg_air: [],
  },
};

const base: TightnessTestInput = {
  fuelGas: 'natural_gas',
  gaugeType: 'electronic',
  installationType: 'existing_appliances',
  meterType: 'U6',
  pipeSections: [{size: 'copper_22', length: 10}],
  letByMovementMbar: 0,
  observedDropMbar: 0,
  smellOfGas: false,
};

// ─── The Edition 4 change ───────────────────────────────────────

test('a drop within permissible limits is NOT a pass on its own', () => {
  // The whole point of Edition 4. IV = 0.01 + (0.0003 × 10) = 0.013 → 4 mbar
  // permitted. A 3 mbar drop is inside that, and still not a pass.
  const result = assessTightnessTest({...base, observedDropMbar: 3}, TABLES);

  assert.equal(result.verdict, 'pipework_only_retest_required');
  assert.notEqual(result.verdict, 'pass');
  assert.match(result.summary, /not yet a pass/);
  assert.ok(result.requiredActions.some(a => /isolate all appliances/i.test(a)));
  assert.ok(result.requiredActions.some(a => /no perceptible movement/i.test(a)));
});

test('the pipework-only retest decides it', () => {
  const within = {...base, observedDropMbar: 3};

  // Movement on pipework only: the drop IS the pipework, so it fails.
  const failed = assessTightnessTest({...within, pipeworkOnlyDropMbar: 0.5}, TABLES);
  assert.equal(failed.verdict, 'fail');
  assert.match(failed.summary, /attributable to the installation pipework/);

  // No movement on pipework only: the drop was the appliances, so it passes.
  const passed = assessTightnessTest({...within, pipeworkOnlyDropMbar: 0}, TABLES);
  assert.equal(passed.verdict, 'pass');
});

test('pipework only and new appliances allow no movement at all', () => {
  for (const installationType of ['pipework_only', 'new_appliances_only'] as const) {
    const result = assessTightnessTest(
      {...base, installationType, observedDropMbar: 0.5},
      TABLES,
    );
    assert.equal(result.verdict, 'fail', `${installationType} should fail on any movement`);
    assert.match(result.summary, /no perceptible movement is permitted/);
  }
});

test('appliances that cannot be isolated get the stricter rule, not the softer one', () => {
  // The standard applies "no perceptible movement" in that case. A tool that
  // instead fell back to the permissible-limits table would be more lenient
  // exactly where it has least information.
  const result = assessTightnessTest(
    {...base, observedDropMbar: 3, appliancesCannotBeIsolated: true},
    TABLES,
  );
  assert.equal(result.verdict, 'fail');
  assert.match(result.reasoning.join(' '), /cannot be isolated/);
});

test('no perceptible movement is a pass without needing a volume', () => {
  const result = assessTightnessTest({...base, observedDropMbar: 0}, TABLES);
  assert.equal(result.verdict, 'pass');
  assert.match(result.summary, /no perceptible movement/i);
  assert.equal(result.volume, null, 'no need to calculate IV when nothing moved');
});

test('a drop beyond the permitted figure fails', () => {
  const result = assessTightnessTest({...base, observedDropMbar: 5}, TABLES);
  assert.equal(result.verdict, 'fail');
  assert.match(result.summary, /exceeds the 4 mbar permitted/);
  assert.ok(result.requiredActions.some(a => /trace and repair|made safe/i.test(a)));
});

// ─── Let-by comes first ─────────────────────────────────────────

test('a let-by failure stops the test', () => {
  const result = assessTightnessTest({...base, letByMovementMbar: 1}, TABLES);
  assert.equal(result.verdict, 'fail');
  assert.match(result.summary, /Let-by test failed/);
  assert.ok(result.requiredActions.some(a => /Do not proceed/.test(a)));
});

test('an unrecorded let-by is incomplete, never a pass', () => {
  const result = assessTightnessTest({...base, letByMovementMbar: null}, TABLES);
  assert.equal(result.verdict, 'incomplete');
  assert.match(result.summary, /7–10 mbar for 1 minute/);
});

test('an unrecorded drop is incomplete', () => {
  const result = assessTightnessTest({...base, observedDropMbar: null}, TABLES);
  assert.equal(result.verdict, 'incomplete');
});

// ─── A smell of gas overrides the gauge ─────────────────────────

test('a smell of gas fails an otherwise passing test', () => {
  const result = assessTightnessTest({...base, observedDropMbar: 0, smellOfGas: true}, TABLES);
  assert.equal(result.verdict, 'fail');
  assert.match(result.summary, /gas can be smelled/i);
});

test('an unanswered smell check leaves the LDF actions outstanding', () => {
  const result = assessTightnessTest(
    {...base, observedDropMbar: 0, smellOfGas: undefined},
    TABLES,
  );
  assert.equal(result.verdict, 'pass');
  assert.ok(result.requiredActions.some(a => /leak detection fluid/i.test(a)));
});

// ─── Installation Volume ────────────────────────────────────────

test('IV is the meter plus every pipe section', () => {
  const volume = calculateInstallationVolume(
    {
      meterType: 'U6',
      pipeSections: [
        {size: 'copper_15', length: 5},   // 0.0005
        {size: 'copper_22', length: 10},  // 0.003
        {size: 'copper_28', length: 2},   // 0.001
      ],
    },
    TABLES,
  );
  assert.equal(volume.meterVolume, 0.01);
  assert.equal(volume.pipeworkVolume, 0.0045);
  assert.equal(volume.total, 0.0145);
  assert.deepEqual(volume.unknown, []);
});

test('an unknown pipe size is reported, not counted as zero', () => {
  // Silently contributing nothing would understate the volume, and a smaller
  // volume means a tighter permitted drop — which looks cautious and is
  // actually just wrong.
  const volume = calculateInstallationVolume(
    {meterType: 'U6', pipeSections: [{size: 'copper_35', length: 4}]},
    TABLES,
  );
  assert.deepEqual(volume.unknown, ['pipe copper_35']);
});

test('an unknown meter is reported', () => {
  const volume = calculateInstallationVolume(
    {meterType: 'U16', pipeSections: []},
    TABLES,
  );
  assert.deepEqual(volume.unknown, ['meter U16']);
});

test('a missing volume figure sends the engineer to the standard', () => {
  const result = assessTightnessTest(
    {...base, observedDropMbar: 3, pipeSections: [{size: 'copper_35', length: 4}]},
    TABLES,
  );
  assert.equal(result.verdict, 'outside_tables');
  assert.notEqual(result.verdict, 'pass');
  assert.ok(result.requiredActions.some(a => /IGEM\/UP\/1B Edition 4/.test(a)));
});

test('a nonsense length is reported rather than silently dropped', () => {
  for (const length of [NaN, -3, Infinity]) {
    const volume = calculateInstallationVolume(
      {meterType: 'U6', pipeSections: [{size: 'copper_22', length}]},
      TABLES,
    );
    assert.equal(volume.unknown.length, 1, `${length} should be reported`);
  }
});

// ─── Bands ──────────────────────────────────────────────────────

test('the permitted drop comes from the volume band', () => {
  assert.equal(permissibleDropFor('natural_gas', 0.01, TABLES), 4);
  assert.equal(permissibleDropFor('natural_gas', 0.03, TABLES), 2);
  assert.equal(permissibleDropFor('natural_gas', 5, TABLES), 1, 'the open-ended band');
});

test('band edges are inclusive at the lower bound', () => {
  assert.equal(permissibleDropFor('natural_gas', 0, TABLES), 4);
  assert.equal(permissibleDropFor('natural_gas', 0.05, TABLES), 2);
});

test('a fuel gas with no table yields no figure rather than a default', () => {
  assert.equal(permissibleDropFor('lpg_air', 0.01, TABLES), null);
  const result = assessTightnessTest(
    {...base, fuelGas: 'lpg_air', observedDropMbar: 3},
    TABLES,
  );
  assert.equal(result.verdict, 'outside_tables');
});

test('each fuel gas carries its own test pressure', () => {
  const ng = assessTightnessTest(base, TABLES);
  const lpg = assessTightnessTest({...base, fuelGas: 'lpg'}, TABLES);
  assert.equal(ng.testPressureMbar, 20);
  assert.equal(lpg.testPressureMbar, 45);
});

// ─── The engine never guesses ───────────────────────────────────

test('no input combination produces a pass by default', () => {
  // A verdict of 'pass' must always be reachable only through an explicit
  // branch. This sweeps the obvious permutations looking for an accidental one.
  const drops = [null, 0, 0.5, 3, 5];
  const types = ['pipework_only', 'new_appliances_only', 'existing_appliances'] as const;

  for (const observedDropMbar of drops) {
    for (const installationType of types) {
      const result = assessTightnessTest(
        {...base, observedDropMbar, installationType, smellOfGas: false},
        TABLES,
      );
      if (result.verdict === 'pass') {
        assert.equal(
          observedDropMbar, 0,
          `pass reached with a ${observedDropMbar} mbar drop on ${installationType}`,
        );
      }
    }
  }
});

test('every verdict carries a reason and a next action unless it passed', () => {
  const cases: TightnessTestInput[] = [
    {...base, letByMovementMbar: 2},
    {...base, observedDropMbar: 5},
    {...base, observedDropMbar: 3},
    {...base, observedDropMbar: null},
    {...base, observedDropMbar: 3, pipeSections: [{size: 'nope', length: 1}]},
  ];
  for (const input of cases) {
    const result = assessTightnessTest(input, TABLES);
    assert.ok(result.summary.length > 0, 'every verdict needs a summary');
    if (result.verdict !== 'pass') {
      assert.ok(result.requiredActions.length > 0, `${result.verdict} needs an action`);
    }
  }
});
