import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessTightnessTest,
  calculateInstallationVolume,
  perceptibleThresholdMbar,
  permissibleBandFor,
  permissibleDropFor,
  purgeVolume,
  type TightnessTables,
  type TightnessTestInput,
} from '../src/utils/tightnessTest';
import {IGEM_UP_1B_EDITION_4, MAX_TABLE_VOLUME_M3} from '../src/utils/tightnessTables';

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
  testPressureMbar: {natural_gas: 20, lpg_propane: 45, lpg_butane: 30, lpg_air: 20},
  meterVolume: {U6: 0.01, G4: 0.005},
  pipeVolumePerMetre: {copper_15: 0.0001, copper_22: 0.0003, copper_28: 0.0005},
  pipeLabel: {copper_15: '15mm', copper_22: '22mm', copper_28: '28mm'},
  // Zero here so the existing volume arithmetic stays legible; the allowance
  // has its own tests below.
  fittingsAllowance: 0,
  permissibleLimits: {
    natural_gas: [
      {ivFrom: 0, ivTo: 0.02, maxDropMbar: 4},
      {ivFrom: 0.02, ivTo: 0.05, maxDropMbar: 2},
      {ivFrom: 0.05, ivTo: null, maxDropMbar: 1},
    ],
    lpg_propane: [{ivFrom: 0, ivTo: 0.02, maxDropMbar: 1}],
    lpg_butane: [{ivFrom: 0, ivTo: 0.02, maxDropMbar: 1}],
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
  const lpg = assessTightnessTest({...base, fuelGas: 'lpg_propane'}, TABLES);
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

// ─── "No perceptible movement" is a defined quantity ───────────
//
// Gas Safe ISU 133 (Ed 2): 0.25 mbar or less on a fluid gauge is not
// perceptible; the same on an electronic gauge, except those reading to one
// decimal place, where it is 0.2 mbar.

test('0.25 mbar or less on a water gauge is a pass, not a leak', () => {
  // Treating anything above zero as movement would fail installations the
  // standard calls gas tight.
  for (const drop of [0, 0.1, 0.2, 0.25]) {
    const result = assessTightnessTest(
      {...base, gaugeType: 'water', observedDropMbar: drop},
      TABLES,
    );
    assert.equal(result.verdict, 'pass', `${drop} mbar should be a pass`);
  }
});

test('just over the threshold is perceptible', () => {
  const result = assessTightnessTest(
    {...base, gaugeType: 'water', observedDropMbar: 0.3, installationType: 'pipework_only'},
    TABLES,
  );
  assert.equal(result.verdict, 'fail');
});

test('an electronic gauge reading to one decimal place uses 0.2 mbar', () => {
  assert.equal(perceptibleThresholdMbar('electronic', true), 0.2);
  assert.equal(perceptibleThresholdMbar('electronic', false), 0.25);
  assert.equal(perceptibleThresholdMbar('water'), 0.25);

  const borderline = {
    ...base,
    gaugeType: 'electronic' as const,
    electronicReadsOneDecimal: true,
    installationType: 'pipework_only' as const,
    observedDropMbar: 0.25,
  };
  // 0.25 is within tolerance on a two-decimal gauge and over it on a
  // one-decimal one.
  assert.equal(assessTightnessTest(borderline, TABLES).verdict, 'fail');
  assert.equal(
    assessTightnessTest({...borderline, electronicReadsOneDecimal: false}, TABLES).verdict,
    'pass',
  );
});

test('the let-by threshold is the same definition', () => {
  // A water gauge twitching 0.2 mbar on let-by is not a let-by.
  const result = assessTightnessTest(
    {...base, gaugeType: 'water', letByMovementMbar: 0.2},
    TABLES,
  );
  assert.notEqual(result.verdict, 'fail');
  assert.equal(
    assessTightnessTest({...base, gaugeType: 'water', letByMovementMbar: 0.4}, TABLES).verdict,
    'fail',
  );
});

test('the pipework-only retest uses it too', () => {
  const within = {...base, observedDropMbar: 3, gaugeType: 'water' as const};
  assert.equal(
    assessTightnessTest({...within, pipeworkOnlyDropMbar: 0.2}, TABLES).verdict,
    'pass',
    '0.2 mbar on pipework only is not perceptible movement',
  );
  assert.equal(
    assessTightnessTest({...within, pipeworkOnlyDropMbar: 0.5}, TABLES).verdict,
    'fail',
  );
});

test('purge volume is one and a half times the installation volume', () => {
  // Edition 4 applies PV = 1.5 x IV on all installations; meter size and pipe
  // diameter used to determine it.
  assert.equal(purgeVolume(0.02), 0.03);
  assert.equal(purgeVolume(0), 0);
});

// ─── The real Edition 4 tables ──────────────────────────────────
//
// Transcribed from Registered Gas Engineer's reproduction of Tables 2, 3 and
// 5, corroborated against Gas Safe ISU 133 Ed 2 for LPG. These assert the
// transcription itself, so a typo in a safety figure fails here rather than on
// a doorstep.

test('natural gas bands match Table 3 exactly', () => {
  const ng = (iv: number) => permissibleDropFor('natural_gas', iv, IGEM_UP_1B_EDITION_4);
  assert.equal(ng(0.004), 8, '≤ 0.005 m³ → 8 mbar');
  assert.equal(ng(0.005), 8, 'the bound is inclusive');
  assert.equal(ng(0.0051), 4, '> 0.005 ≤ 0.010 → 4 mbar');
  assert.equal(ng(0.010), 4);
  assert.equal(ng(0.0101), 2.5, '> 0.010 ≤ 0.015 → 2.5 mbar');
  assert.equal(ng(0.015), 2.5);
  assert.equal(ng(0.0151), 1, '> 0.015 ≤ 0.035 → 1 mbar');
  assert.equal(ng(0.035), 1);
});

test('LPG/air bands match Table 2', () => {
  const air = (iv: number) => permissibleDropFor('lpg_air', iv, IGEM_UP_1B_EDITION_4);
  assert.equal(air(0.02), 1.5, '≤ 0.025 m³ → 1.5 mbar');
  assert.equal(air(0.025), 1.5);
  assert.equal(air(0.03), 0.5, '> 0.025 ≤ 0.035 → 0.5 mbar');
});

test('LPG bands match Table 5, including the no-movement band', () => {
  const lpg = (iv: number) => permissibleBandFor('lpg_propane', iv, IGEM_UP_1B_EDITION_4);
  assert.equal(lpg(0.002)?.maxDropMbar, 2);
  assert.equal(lpg(0.004)?.maxDropMbar, 1);
  assert.equal(lpg(0.008)?.maxDropMbar, 0.5);

  // The largest band is stricter than the one below it, not softer.
  const largest = lpg(0.02);
  assert.equal(largest?.noPerceptibleMovement, true);
  assert.equal(largest?.maxDropMbar, null);
});

test('a no-movement band fails a drop the band below would permit', () => {
  // 0.4 mbar is inside the 0.5 mbar band, and not permitted above it.
  const input: TightnessTestInput = {
    fuelGas: 'lpg_propane',
    gaugeType: 'water',
    installationType: 'existing_appliances',
    meterType: 'X',
    pipeSections: [],
    letByMovementMbar: 0,
    observedDropMbar: 0.4,
    smellOfGas: false,
  };
  const tables = {
    ...IGEM_UP_1B_EDITION_4,
    meterVolume: {X: 0.02},
  };
  const result = assessTightnessTest(input, tables);
  assert.equal(result.verdict, 'fail');
  assert.match(result.summary, /permits no perceptible movement/);
});

test('every table stops at 0.035 m³', () => {
  // Above that this method does not apply, and the engine must say so rather
  // than extrapolate the last band upwards.
  for (const fuel of ['natural_gas', 'lpg_propane', 'lpg_butane', 'lpg_air'] as const) {
    assert.equal(
      permissibleBandFor(fuel, 0.04, IGEM_UP_1B_EDITION_4), null,
      `${fuel} should have no band above ${MAX_TABLE_VOLUME_M3} m³`,
    );
  }
});

test('the shipped tables carry their source', () => {
  assert.match(IGEM_UP_1B_EDITION_4.source, /Edition 4/);
  assert.match(IGEM_UP_1B_EDITION_4.source, /ISU 133/);
});

test('the volume figures carry their provenance', () => {
  // An engineer reading a verdict deserves to know where the numbers came
  // from. They are no longer the unverified derivation they started as —
  // they match an independent Edition 4 implementation to the digit — but
  // the string still has to say what it is rather than claim the standard.
  assert.match(IGEM_UP_1B_EDITION_4.source, /Edition 4/);
  assert.match(IGEM_UP_1B_EDITION_4.source, /Table 1/);
  assert.doesNotMatch(IGEM_UP_1B_EDITION_4.source, /UNVERIFIED/);
});

test('a U6 lands in the 4 mbar band, as Edition 3 also allowed', () => {
  // The cross-check that makes these figures credible: 0.008 m³ is already
  // past 0.005 before any pipework, so a U6 job sits in the 4 mbar band —
  // which is what Edition 3 permitted for a U6 with pipework up to 28 mm.
  const volume = calculateInstallationVolume(
    {meterType: 'U6', pipeSections: []},
    IGEM_UP_1B_EDITION_4,
  );
  assert.equal(volume.total, 0.008);
  assert.equal(permissibleDropFor('natural_gas', volume.total, IGEM_UP_1B_EDITION_4), 4);
});

test('an E6 keeps the 8 mbar band and a U16 drops to 1', () => {
  const iv = (meterType: string) =>
    calculateInstallationVolume({meterType, pipeSections: []}, IGEM_UP_1B_EDITION_4).total;

  assert.equal(permissibleDropFor('natural_gas', iv('E6'), IGEM_UP_1B_EDITION_4), 8);
  assert.equal(permissibleDropFor('natural_gas', iv('U16'), IGEM_UP_1B_EDITION_4), 1);
});

test('no meter contributes nothing, and is not an unknown', () => {
  // Testing downstream of the ECV with no meter in the section under test.
  const volume = calculateInstallationVolume(
    {meterType: 'none', pipeSections: [{size: 'copper_22', length: 10}]},
    IGEM_UP_1B_EDITION_4,
  );
  assert.deepEqual(volume.unknown, []);
  assert.equal(volume.meterVolume, 0);
  // 10 m of 22mm at 0.00032 is 0.0032, plus 10% for fittings.
  assert.equal(volume.total, 0.00352);
});

test('a real job now computes end to end', () => {
  // U6 plus 12 m of 22 mm: 0.008 + 0.00384 = 0.01184 → the 2.5 mbar band.
  const result = assessTightnessTest(
    {
      fuelGas: 'natural_gas', gaugeType: 'water',
      installationType: 'existing_appliances',
      meterType: 'U6', pipeSections: [{size: 'copper_22', length: 12}],
      letByMovementMbar: 0, observedDropMbar: 2, smellOfGas: false,
    },
    IGEM_UP_1B_EDITION_4,
  );
  // U6 0.008 + 12 m of 22mm (0.00384) + 10% fittings on the pipework.
  assert.equal(result.volume?.total, 0.01222);
  assert.equal(result.permissibleDropMbar, 2.5);
  // Within limits — and therefore still not a pass without the retest.
  assert.equal(result.verdict, 'pipework_only_retest_required');
});

test('a pipe size with no figure still refuses rather than assuming zero', () => {
  const result = assessTightnessTest(
    {
      fuelGas: 'natural_gas', gaugeType: 'water',
      installationType: 'existing_appliances',
      meterType: 'U6', pipeSections: [{size: 'steel_1in', length: 4}],
      letByMovementMbar: 0, observedDropMbar: 2, smellOfGas: false,
    },
    IGEM_UP_1B_EDITION_4,
  );
  assert.equal(result.verdict, 'outside_tables');
});

// ─── Where the calculator is allowed to live ────────────────────

test('the calculator is in the toolbox and on no form', () => {
  // It is a working aid, not a record. A calculator wired into a certificate
  // would put its own arithmetic on a signed safety document, and the
  // engineer's signature would be covering a result nobody checked — doubly
  // wrong while the volume figures are corroborated rather than verified.
  const {readdirSync, readFileSync, statSync} = require('node:fs');
  const {join} = require('node:path');
  const appDir = new URL('../app', import.meta.url).pathname;

  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (!/\.tsx?$/.test(entry)) continue;
      const source = readFileSync(full, 'utf8');
      if (!/utils\/tightness(Test|Tables)/.test(source)) continue;
      if (!full.includes('/toolbox/')) offenders.push(full.replace(appDir, 'app'));
    }
  };
  walk(appDir);

  assert.deepEqual(
    offenders, [],
    `the tightness calculator must stay in the toolbox:\n${offenders.join('\n')}`,
  );
});

// ─── Fittings ───────────────────────────────────────────────────

test('fittings add their allowance on top of the pipe runs', () => {
  // Elbows, tees, valves and the meter union hold gas that the length of the
  // run does not account for. The standard adds a flat 10%.
  const withFittings: TightnessTables = {...TABLES, fittingsAllowance: 0.10};
  const volume = calculateInstallationVolume(
    {meterType: 'U6', pipeSections: [{size: 'copper_22', length: 100}]},
    withFittings,
  );

  assert.equal(volume.pipeworkVolume, 0.03);          // 100 m at 0.0003
  assert.equal(volume.fittingsVolume, 0.003);         // 10% of the pipework
  assert.equal(volume.total, 0.043);                  // plus the 0.01 meter
});

test('the allowance applies to pipework only, never to the meter', () => {
  // The meter's volume is its actual measured internal volume. There are no
  // fittings inside it to allow for.
  const withFittings: TightnessTables = {...TABLES, fittingsAllowance: 0.10};
  const volume = calculateInstallationVolume(
    {meterType: 'U6', pipeSections: []},
    withFittings,
  );

  assert.equal(volume.pipeworkVolume, 0);
  assert.equal(volume.fittingsVolume, 0);
  assert.equal(volume.total, 0.01, 'the meter was uplifted');
});

test('omitting the allowance errs towards passing, which is why it is here', () => {
  // Smaller volume -> lower band -> LARGER permitted drop. So leaving the
  // fittings out does not round against the engineer, it rounds against the
  // householder. This locks the direction in.
  const sections = [{size: 'copper_22', length: 70}];

  const without = calculateInstallationVolume(
    {meterType: 'G4', pipeSections: sections}, {...TABLES, fittingsAllowance: 0});
  const with10 = calculateInstallationVolume(
    {meterType: 'G4', pipeSections: sections}, {...TABLES, fittingsAllowance: 0.10});

  assert.ok(with10.total > without.total);

  const bandWithout = permissibleBandFor('natural_gas', without.total, TABLES);
  const bandWith = permissibleBandFor('natural_gas', with10.total, TABLES);
  assert.ok(
    (bandWith?.maxDropMbar ?? 0) <= (bandWithout?.maxDropMbar ?? 0),
    'allowing for fittings must never permit a larger drop',
  );
});

test('propane and butane run at different pressures', () => {
  // They shared one bucket until butane's figure was known. Pressurising a
  // butane installation to propane's 37 mbar is not a rounding error.
  const {testPressureMbar: p} = IGEM_UP_1B_EDITION_4;
  assert.equal(p.lpg_propane, 37);
  assert.equal(p.lpg_butane, 28);
  assert.notEqual(p.lpg_propane, p.lpg_butane);
});

test('propane and butane share one set of limits, by reference', () => {
  // The same array, not a copy — so an edit to one cannot silently leave the
  // other behind.
  const {permissibleLimits: l} = IGEM_UP_1B_EDITION_4;
  assert.equal(l.lpg_propane, l.lpg_butane);
});

test('every fuel gas has a test pressure and a set of limits', () => {
  const fuels = ['natural_gas', 'lpg_propane', 'lpg_butane', 'lpg_air'] as const;
  for (const fuel of fuels) {
    assert.ok((IGEM_UP_1B_EDITION_4.testPressureMbar[fuel] ?? 0) > 0,
              `${fuel} has no test pressure`);
    assert.ok(IGEM_UP_1B_EDITION_4.permissibleLimits[fuel].length > 0,
              `${fuel} has no limits`);
  }
});
