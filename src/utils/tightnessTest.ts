// Tightness testing to IGEM/UP/1B Edition 4.
//
// Edition 4 (Communication 1903) came into effect in March 2026 and Edition 3
// was withdrawn on 30 September 2026, so Edition 3 is the wrong answer now.
// The two changes that matter:
//
//  1. Permissible pressure drops are determined by the Installation Volume
//     (IV) rather than by meter size alone.
//  2. Where there is any perceptible movement of the gauge, that movement must
//     be shown NOT to be attributable to the installation pipework.
//
// Point 2 is the one that turns an Edition 3 pass into an Edition 4 fail, and
// it is the reason this is a decision engine rather than a sum. Under Edition 3
// a drop within the permitted figure was a pass. Under Edition 4, a drop within
// permissible limits is *not* a pass: the appliances must then be isolated and
// the test repeated on pipework only, where no perceptible movement at all is
// allowed. An engineer working from memory of the old rules will stop one step
// early, which is precisely the step that catches a leaking pipe.
//
// Source for the procedure encoded below: Gas Safe Register Industry Standard
// Update 133 (Edition 2), 15 April 2026, "IGEM/UP/1B Edition 4 Tightness
// testing and direct purging of small Liquefied Petroleum Gas/Air, Natural Gas
// and Liquefied Petroleum Gas installations".
//
// The procedure is encoded here. The NUMBERS are not: the Permissible Limits
// tables and the meter and pipe volume figures live in the standard itself, and
// are supplied to this module rather than guessed at. See TightnessTables.

// ─── Inputs ─────────────────────────────────────────────────────

// Propane and butane are separated because they run at different pressures —
// 37 mbar against 28–30 — and a calculator that tells an engineer the wrong
// figure to pressurise to is worse than one that says nothing. They shared a
// single 'lpg' bucket until butane's pressure was confirmed, at which point
// the bucket could no longer hold both.
export type FuelGas = 'natural_gas' | 'lpg_propane' | 'lpg_butane' | 'lpg_air';

/**
 * Water gauge or electronic. Both are judged on "perceptible movement", but
 * what is perceptible differs — an electronic gauge resolves a drop a water
 * gauge cannot show — so the reading is recorded with the instrument that
 * produced it.
 */
export type GaugeType = 'water' | 'electronic';

/**
 * What counts as "no perceptible movement", in mbar.
 *
 * Quoted from Gas Safe Register ISU 133 (Edition 2, 15 April 2026):
 *
 *   "A movement of 0.25 mbar or less on a fluid (water) gauge is considered to
 *    be 'not perceptible'."
 *
 *   "Where an electronic gauge is used, the pass criteria of 'no perceptible
 *    movement' is considered to be a maximum of 0.25 mbar, except for those
 *    gauges that read to one decimal place, where 'no perceptible movement' is
 *    considered a maximum of 0.2 mbar."
 *
 * This matters more than it looks. Treating any reading above zero as movement
 * would fail installations the standard calls gas tight — an electronic gauge
 * showing 0.1 mbar of drift is a pass, not a leak.
 */
export function perceptibleThresholdMbar(
  gaugeType: GaugeType,
  electronicReadsOneDecimal?: boolean,
): number {
  if (gaugeType === 'electronic' && electronicReadsOneDecimal) return 0.2;
  return 0.25;
}

/** Is a reading perceptible movement, as the standard defines it? */
export function isPerceptibleMovement(
  dropMbar: number,
  gaugeType: GaugeType,
  electronicReadsOneDecimal?: boolean,
): boolean {
  return dropMbar > perceptibleThresholdMbar(gaugeType, electronicReadsOneDecimal);
}

/**
 * Purge volume, revised in Edition 4.
 *
 * ISU 133: "the updated procedures state that the installation volume (IV)
 * needs to be calculated and the formula of PV = 1.5 x IV is applied on all
 * installations". Previously meter size and pipe diameter determined it.
 */
export function purgeVolume(installationVolume: number): number {
  return round(installationVolume * 1.5);
}

/**
 * What is connected, which decides which rule applies.
 *
 *  pipework_only       — no perceptible movement permitted
 *  new_appliances_only — no perceptible movement permitted
 *  existing_appliances — a drop may be within permissible limits, then the
 *                        pipework-only retest decides it
 */
export type InstallationType = 'pipework_only' | 'new_appliances_only' | 'existing_appliances';

export interface PipeSection {
  /** A key into the tables' pipeVolumePerMetre map, e.g. 'copper_22'. */
  size: string;
  /** Metres. */
  length: number;
}

export interface TightnessTestInput {
  fuelGas: FuelGas;
  gaugeType: GaugeType;
  /** Electronic gauges reading to one decimal place use a 0.2 mbar threshold. */
  electronicReadsOneDecimal?: boolean;
  installationType: InstallationType;

  /** A key into the tables' meterVolume map, e.g. 'U6'. */
  meterType: string;
  pipeSections: PipeSection[];

  /** Let-by: held at 7–10 mbar for 1 minute. Any movement is a let-by fail. */
  letByMovementMbar: number | null;

  /** The tightness test proper: 1 min stabilisation, then 2 minutes. */
  observedDropMbar: number | null;

  /**
   * The second test, appliances isolated, pipework only. Required whenever a
   * drop was observed with existing appliances connected and that drop was
   * within permissible limits.
   */
  pipeworkOnlyDropMbar?: number | null;

  /**
   * Set when isolating appliances is not reasonably practicable. The standard
   * then requires the test to be carried out with appliances connected and the
   * "no perceptible movement" criterion applied — which is stricter, not more
   * lenient.
   */
  appliancesCannotBeIsolated?: boolean;

  /** The final check after re-introducing appliances and testing joints with LDF. */
  smellOfGas?: boolean;
}

// ─── Tables, supplied from the standard ─────────────────────────

export interface PermissibleLimit {
  /** Exclusive lower bound of the IV band, in cubic metres. */
  ivFrom: number;
  /** Inclusive upper bound, or null for "and above". */
  ivTo: number | null;
  /**
   * Maximum permitted drop over the 2-minute test, in mbar — or null when the
   * band permits no perceptible movement at all. The LPG table's largest band
   * is exactly that, and it is a STRICTER requirement than the 0.5 mbar band
   * below it, so it cannot be modelled as a very small number without
   * inverting the meaning.
   */
  maxDropMbar: number | null;
  noPerceptibleMovement?: boolean;
}

export interface TightnessTables {
  /** Test pressure for the tightness test proper, per fuel gas, in mbar. */
  testPressureMbar: Partial<Record<FuelGas, number>>;
  /** Internal volume of the meter, cubic metres, by meter type. */
  meterVolume: Record<string, number>;
  /** Internal volume per metre of pipe, cubic metres, by size key. */
  pipeVolumePerMetre: Record<string, number>;
  /** What each pipe size key is called on screen. */
  pipeLabel: Record<string, string>;
  /** Flat uplift on pipework volume for fittings, as a fraction (0.10 = 10%). */
  fittingsAllowance: number;
  /** Permissible limits by fuel gas, as IV bands. */
  permissibleLimits: Record<FuelGas, PermissibleLimit[]>;
  /** Which edition and date these figures were taken from. */
  source: string;
}

// ─── Volume ─────────────────────────────────────────────────────

export interface VolumeBreakdown {
  meterVolume: number;
  /** Pipe runs only, before the fittings allowance. */
  pipeworkVolume: number;
  /** The fittings uplift applied to the pipework. */
  fittingsVolume: number;
  /** Installation Volume, cubic metres. */
  total: number;
  /** Any size or meter key that is not in the tables. */
  unknown: string[];
}

/**
 * Installation Volume: the meter plus the pipework.
 *
 * Anything not in the tables is reported rather than treated as zero. A
 * missing pipe size silently contributing nothing would understate the volume,
 * and understating the volume tightens the permitted drop — which sounds
 * safe and is not, because it makes a sound installation look like a failure
 * and invites the engineer to distrust the tool.
 */
export function calculateInstallationVolume(
  input: Pick<TightnessTestInput, 'meterType' | 'pipeSections'>,
  tables: TightnessTables,
): VolumeBreakdown {
  const unknown: string[] = [];

  const meterVolume = tables.meterVolume[input.meterType];
  if (meterVolume === undefined) unknown.push(`meter ${input.meterType}`);

  let pipeworkVolume = 0;
  for (const section of input.pipeSections) {
    const perMetre = tables.pipeVolumePerMetre[section.size];
    if (perMetre === undefined) {
      unknown.push(`pipe ${section.size}`);
      continue;
    }
    const length = Number(section.length);
    if (!Number.isFinite(length) || length < 0) {
      unknown.push(`length for ${section.size}`);
      continue;
    }
    pipeworkVolume += perMetre * length;
  }

  const meter = meterVolume ?? 0;
  // Fittings hold gas the run length does not account for. Omitting this
  // under-states the volume, which drops the installation into a lower band,
  // and a lower band permits a larger drop — so the omission errs towards
  // passing a test that should fail.
  const fittings = pipeworkVolume * tables.fittingsAllowance;

  return {
    meterVolume: meter,
    pipeworkVolume: round(pipeworkVolume),
    fittingsVolume: round(fittings),
    total: round(meter + pipeworkVolume + fittings),
    unknown,
  };
}

/** Five decimals: installation volumes are small numbers in cubic metres. */
function round(value: number): number {
  return Math.round(value * 100000) / 100000;
}

/**
 * The band an Installation Volume falls in.
 *
 * Bounds are read as the tables state them: "> 0.005 m³ ≤ 0.010 m³", so the
 * lower bound is exclusive and the upper inclusive. The first band is written
 * "≤ 0.005 m³" with no lower bound, which ivFrom: 0 expresses — a volume of
 * exactly zero is not a real installation, so nothing is lost at that edge.
 */
export function permissibleBandFor(
  fuelGas: FuelGas,
  installationVolume: number,
  tables: TightnessTables,
): PermissibleLimit | null {
  const bands = tables.permissibleLimits[fuelGas] ?? [];
  return bands.find(b =>
    (installationVolume > b.ivFrom || b.ivFrom === 0)
    && (b.ivTo === null || installationVolume <= b.ivTo)) ?? null;
}

export function permissibleDropFor(
  fuelGas: FuelGas,
  installationVolume: number,
  tables: TightnessTables,
): number | null {
  return permissibleBandFor(fuelGas, installationVolume, tables)?.maxDropMbar ?? null;
}

// ─── Assessment ─────────────────────────────────────────────────

export type Verdict =
  /** Gas tight. Nothing further required beyond the LDF check on joints. */
  | 'pass'
  /** The escape must be traced and repaired, or the installation made safe. */
  | 'fail'
  /** Within permissible limits, but the pipework-only retest has not been done. */
  | 'pipework_only_retest_required'
  /** Not enough has been entered to decide. */
  | 'incomplete'
  /** The tables do not cover this installation; refer to the standard. */
  | 'outside_tables';

export interface Assessment {
  verdict: Verdict;
  /** One line stating the outcome, for the engineer and for the certificate. */
  summary: string;
  /** What the standard requires next. Empty on a pass. */
  requiredActions: string[];
  /** How the verdict was reached, in order. */
  reasoning: string[];
  volume: VolumeBreakdown | null;
  permissibleDropMbar: number | null;
  testPressureMbar: number | null;
}

const LET_BY_WINDOW = 'held at 7–10 mbar for 1 minute';

/**
 * Decide the outcome of a tightness test.
 *
 * Never returns 'pass' by default. Every path to a pass is explicit, and
 * anything unrecognised returns 'incomplete' or 'outside_tables' so the
 * engineer is sent to the standard rather than given a verdict the tool cannot
 * justify.
 */
export function assessTightnessTest(
  input: TightnessTestInput,
  tables: TightnessTables,
): Assessment {
  const reasoning: string[] = [];
  const testPressureMbar = tables.testPressureMbar[input.fuelGas] ?? null;

  // ── Let-by comes first: a leaking ECV invalidates everything after it ──
  if (input.letByMovementMbar === null || input.letByMovementMbar === undefined) {
    return incomplete(
      `Record the let-by test (${LET_BY_WINDOW}) before the tightness test.`,
      reasoning, testPressureMbar,
    );
  }

  if (isPerceptibleMovement(input.letByMovementMbar, input.gaugeType, input.electronicReadsOneDecimal)) {
    reasoning.push(`Let-by showed ${input.letByMovementMbar} mbar of movement.`);
    return {
      verdict: 'fail',
      summary: 'Let-by test failed — gas is passing the control valve.',
      requiredActions: [
        'Do not proceed with the tightness test.',
        'Trace and repair the let-by, or disconnect the installation from the gas supply and make it safe.',
      ],
      reasoning,
      volume: null,
      permissibleDropMbar: null,
      testPressureMbar,
    };
  }
  reasoning.push(`Let-by: no perceptible movement ${LET_BY_WINDOW}.`);

  if (input.observedDropMbar === null || input.observedDropMbar === undefined) {
    return incomplete(
      'Record the pressure drop observed over the 2-minute test.',
      reasoning, testPressureMbar,
    );
  }

  const threshold = perceptibleThresholdMbar(input.gaugeType, input.electronicReadsOneDecimal);

  // ── No perceptible movement is a pass on any installation ──
  //
  // "No perceptible movement" is a defined quantity, not zero: 0.25 mbar or
  // less on a water gauge, and the same on an electronic one unless it reads
  // to a single decimal place, where it is 0.2.
  if (!isPerceptibleMovement(input.observedDropMbar, input.gaugeType, input.electronicReadsOneDecimal)) {
    reasoning.push(
      `${input.observedDropMbar} mbar is within the ${threshold} mbar that counts as no perceptible movement.`,
    );
    return withSmellCheck({
      verdict: 'pass',
      summary: 'Gas tight — no perceptible movement of the gauge.',
      requiredActions: [],
      reasoning,
      volume: null,
      permissibleDropMbar: null,
      testPressureMbar,
    }, input);
  }

  reasoning.push(`Gauge moved ${input.observedDropMbar} mbar over 2 minutes.`);

  // ── Pipework only, or new appliances only: nothing is permitted ──
  //
  // Also the route for an installation whose appliances cannot be isolated,
  // which the standard treats under the same stricter criterion rather than
  // the more lenient one.
  const noMovementAllowed =
    input.installationType === 'pipework_only'
    || input.installationType === 'new_appliances_only'
    || input.appliancesCannotBeIsolated === true;

  if (noMovementAllowed) {
    reasoning.push(
      input.appliancesCannotBeIsolated
        ? 'Appliances cannot be isolated, so no perceptible movement is permitted.'
        : 'Pipework only or new appliances only: no perceptible movement is permitted.',
    );
    return {
      verdict: 'fail',
      summary: 'Failed — no perceptible movement is permitted on this installation.',
      requiredActions: [
        'Trace and repair the escape, or disconnect the installation from the gas supply and make it safe.',
      ],
      reasoning,
      volume: null,
      permissibleDropMbar: null,
      testPressureMbar,
    };
  }

  // ── Existing appliances: the Installation Volume decides the limit ──
  const volume = calculateInstallationVolume(input, tables);

  if (volume.unknown.length > 0) {
    return {
      verdict: 'outside_tables',
      summary: 'Cannot calculate the Installation Volume from what was entered.',
      requiredActions: [
        `No volume figure held for: ${volume.unknown.join(', ')}.`,
        'Refer to IGEM/UP/1B Edition 4 and assess the drop against the standard directly.',
      ],
      reasoning: [...reasoning, 'Installation Volume could not be calculated.'],
      volume,
      permissibleDropMbar: null,
      testPressureMbar,
    };
  }

  const band = permissibleBandFor(input.fuelGas, volume.total, tables);
  reasoning.push(`Installation Volume: ${volume.total} m³.`);

  // A band may require no perceptible movement rather than permit a drop —
  // the largest LPG band does — and that is stricter than the bands below it.
  if (band?.noPerceptibleMovement) {
    reasoning.push('That volume permits no perceptible movement at all.');
    return {
      verdict: 'fail',
      summary: `Failed — an Installation Volume of ${volume.total} m³ permits no perceptible movement.`,
      requiredActions: [
        'Trace and repair the escape, or disconnect the installation from the gas supply and make it safe.',
      ],
      reasoning,
      volume,
      permissibleDropMbar: null,
      testPressureMbar,
    };
  }

  const permissibleDropMbar = band?.maxDropMbar ?? null;

  if (permissibleDropMbar === null) {
    return {
      verdict: 'outside_tables',
      summary: `No permissible limit held for an Installation Volume of ${volume.total} m³.`,
      requiredActions: [
        'Refer to the Permissible Limits table in IGEM/UP/1B Edition 4.',
        'Note that the tables stop at 0.035 m³; above that this method does not apply.',
      ],
      reasoning,
      volume,
      permissibleDropMbar: null,
      testPressureMbar,
    };
  }

  reasoning.push(`Permissible drop for that volume: ${permissibleDropMbar} mbar.`);

  if (input.observedDropMbar > permissibleDropMbar) {
    return {
      verdict: 'fail',
      summary: `Failed — ${input.observedDropMbar} mbar exceeds the ${permissibleDropMbar} mbar permitted.`,
      requiredActions: [
        'Trace and repair the escape, or disconnect the installation from the gas supply and make it safe.',
      ],
      reasoning,
      volume,
      permissibleDropMbar,
      testPressureMbar,
    };
  }

  // ── Within limits is NOT a pass under Edition 4 ──
  //
  // The drop must be shown not to be attributable to the pipework, by
  // isolating the appliances and repeating the test. This is the step Edition 3
  // did not require, and the reason a test that passed last year can fail now.
  if (input.pipeworkOnlyDropMbar === null || input.pipeworkOnlyDropMbar === undefined) {
    return {
      verdict: 'pipework_only_retest_required',
      summary: `${input.observedDropMbar} mbar is within the ${permissibleDropMbar} mbar permitted — but that is not yet a pass.`,
      requiredActions: [
        'Isolate all appliances from the gas supply.',
        'Repeat the tightness test on pipework only.',
        'There must be no perceptible movement of the gauge on that test.',
      ],
      reasoning: [
        ...reasoning,
        'Within permissible limits, so the drop must now be shown not to be attributable to the pipework.',
      ],
      volume,
      permissibleDropMbar,
      testPressureMbar,
    };
  }

  if (isPerceptibleMovement(input.pipeworkOnlyDropMbar, input.gaugeType, input.electronicReadsOneDecimal)) {
    reasoning.push(`Pipework-only test moved ${input.pipeworkOnlyDropMbar} mbar.`);
    return {
      verdict: 'fail',
      summary: 'Failed — the drop is attributable to the installation pipework.',
      requiredActions: [
        'Trace and repair the escape, or disconnect the installation from the gas supply and make it safe.',
      ],
      reasoning,
      volume,
      permissibleDropMbar,
      testPressureMbar,
    };
  }

  reasoning.push('Pipework-only test: no perceptible movement.');
  return withSmellCheck({
    verdict: 'pass',
    summary: `Gas tight — ${input.observedDropMbar} mbar within the ${permissibleDropMbar} mbar permitted, and no movement on pipework only.`,
    requiredActions: [],
    reasoning,
    volume,
    permissibleDropMbar,
    testPressureMbar,
  }, input);
}

/**
 * The last requirement of the procedure: after re-introducing appliances, all
 * disturbed joints and any pipework between an appliance and its isolation
 * valve are tested with leak detection fluid, and there must be no smell of
 * gas. A pass is not a pass while gas can be smelled.
 */
function withSmellCheck(assessment: Assessment, input: TightnessTestInput): Assessment {
  if (input.smellOfGas === true) {
    return {
      ...assessment,
      verdict: 'fail',
      summary: 'Failed — gas can be smelled despite the gauge holding.',
      requiredActions: [
        'Trace the escape with leak detection fluid and repair it, or make the installation safe.',
      ],
      reasoning: [...assessment.reasoning, 'A smell of gas was reported.'],
    };
  }

  if (input.smellOfGas === undefined) {
    return {
      ...assessment,
      requiredActions: [
        'Re-introduce the appliances and test all disturbed joints with leak detection fluid.',
        'Confirm there is no smell of gas.',
      ],
    };
  }

  return assessment;
}

function incomplete(
  message: string,
  reasoning: string[],
  testPressureMbar: number | null,
): Assessment {
  return {
    verdict: 'incomplete',
    summary: message,
    requiredActions: [message],
    reasoning,
    volume: null,
    permissibleDropMbar: null,
    testPressureMbar,
  };
}
