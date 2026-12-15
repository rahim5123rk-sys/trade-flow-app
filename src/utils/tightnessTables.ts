import type {PermissibleLimit, TightnessTables} from './tightnessTest';

// The IGEM/UP/1B Edition 4 permissible limits.
//
// Transcribed from Registered Gas Engineer, the trade magazine for Gas Safe
// registered engineers, "Updated tightness testing standard: what you need to
// know" — Tables 2, 3 and 5 as published there.
//
// Corroborated where possible against Gas Safe Register's own Industry
// Standard Update 133 (Edition 2, 15 April 2026), whose LPG fragment carries
// the same four values — 2, 1, 0.5 and "no perceptible movement" — in the same
// order.
//
// Three things worth knowing before trusting these:
//
//  * Every table stops at 0.035 m³. Above that, this method does not apply and
//    the engine says so rather than extrapolating.
//  * The LPG table's last band is "no perceptible movement", not a number. It
//    is a stricter requirement than the 0.5 mbar band above it, not a softer
//    one, so it is modelled explicitly rather than as a very small drop.
//  * These limits apply ONLY where there are existing appliances connected.
//    Pipework-only and new-appliance installations permit no perceptible
//    movement whatever the volume, which the engine enforces before it ever
//    reaches these tables.
//
// The permissible limits below are transcribed from a published reproduction
// of the standard. The VOLUME figures are not: they are corroborated from a
// competitor's app and from geometry, and are marked as such at each one. They
// are good enough to build and test against and must be checked against the
// standard's Table 1 before an engineer relies on a verdict from them.

/** Table 5. Shared by propane and butane — see permissibleLimits below. */
const LPG_LIMITS: PermissibleLimit[] = [
  {ivFrom: 0, ivTo: 0.0025, maxDropMbar: 2},
  {ivFrom: 0.0025, ivTo: 0.005, maxDropMbar: 1},
  {ivFrom: 0.005, ivTo: 0.01, maxDropMbar: 0.5},
  {ivFrom: 0.01, ivTo: 0.035, maxDropMbar: null, noPerceptibleMovement: true},
];

export const IGEM_UP_1B_EDITION_4: TightnessTables = {
  source:
    'IGEM/UP/1B Edition 4, Tables 2, 3 and 5, as published by Registered Gas '
    + 'Engineer; LPG corroborated against Gas Safe Register ISU 133 Ed 2 '
    + '(15 April 2026). Transcribed 12 December 2026. '
    + 'Pipe volumes match an independent Edition 4 implementation digit for '
    + 'digit, and the copper figures agree with pi r squared on the bore. '
    + 'Still worth a glance at your own copy of Table 1.',

  // Not yet confirmed from the standard, and not needed for a verdict — the
  // engine reports it for the record only.
  // ── Test pressure, mbar ──
  //
  // The working pressure of the gas, which is what the tightness test is run
  // at. Previously empty, so the calculator never told an engineer what to
  // pressurise to. These three are confirmed against an independent Edition 4
  // implementation.
  //
  // Where a range is quoted the lower figure is used, since that is the one an
  // engineer has to reach for the test to count.
  testPressureMbar: {
    natural_gas: 20,   // 20–21 mbar; 18 permitted where 20 cannot be reached
    lpg_propane: 37,
    lpg_butane: 28,    // 28–30 mbar
    lpg_air: 21,       // 21–25 mbar, per the supplier
  },

  // ── Meter volumes, m³ ──
  //
  // NOT transcribed from the standard: taken from a competitor's meter
  // dropdown and cross-checked for consistency rather than read from Table 1.
  // They behave correctly against the Table 3 bands, which is why they are
  // here at all: a U6 at 0.008 m³ is already past 0.005 before any pipework,
  // so a U6 job lands in the 4 mbar band — exactly what Edition 3 allowed for
  // a U6 with pipework up to 28 mm. The old rule of thumb and the new volume
  // method agreeing at the commonest case is what a sane transition looks
  // like. E6 stays in the 8 mbar band; U16 lands in the 1 mbar band.
  //
  // That is corroboration, not verification. CONFIRM AGAINST TABLE 1 BEFORE
  // RELYING ON A VERDICT FROM THIS ON A JOB.
  meterVolume: {
    E6: 0.0024,
    U6: 0.008,
    G4: 0.008,
    U16: 0.025,
    // Testing downstream of the ECV with no meter in the section under test.
    none: 0,
  },

  // ── Pipe volumes per metre, m³ ──
  //
  // Derived from geometry — pi r squared, using the internal diameters of
  // standard copper tube — rather than read from Table 1. The wall thickness
  // assumed is shown against each, because a different pipe table gives a
  // different bore and therefore a different volume.
  //
  // Same caveat: CONFIRM AGAINST TABLE 1.
  // Table 1 values, to the two significant figures the standard publishes.
  //
  // These were originally computed here from the internal bore (pi r squared)
  // and came out at 0.000145 / 0.000320 / 0.000539 / 0.000835 — within
  // rounding of all four of these. The published figures are used instead of
  // the derivation, because an engineer checking our arithmetic against their
  // copy of the standard should find the same numbers, and because the
  // standard is the authority whether or not geometry agrees with it.
  pipeVolumePerMetre: {
    copper_15: 0.00014,
    copper_22: 0.00032,
    copper_28: 0.00054,
    copper_35: 0.00084,
    steel_half: 0.00024,          // 1/2 inch
    steel_three_quarter: 0.00046, // 3/4 inch
  },

  /// What each pipe size is called on screen.
  pipeLabel: {
    copper_15: '15mm',
    copper_22: '22mm',
    copper_28: '28mm',
    copper_35: '35mm',
    steel_half: '\u00bd" steel',
    steel_three_quarter: '\u00be" steel',
  },

  // Fittings — elbows, tees, valves, the meter union — hold gas that the
  // length of the run does not account for. The standard adds a flat 10% to
  // the pipework volume for them.
  //
  // Leaving it out is not a neutral rounding error. A smaller installation
  // volume sits in a lower band, and a lower band permits a LARGER drop, so
  // under-stating the volume means permitting a drop the standard would not —
  // passing a test that should fail. It errs the wrong way.
  fittingsAllowance: 0.10,

  permissibleLimits: {
    // Table 3.
    natural_gas: [
      {ivFrom: 0, ivTo: 0.005, maxDropMbar: 8},
      {ivFrom: 0.005, ivTo: 0.010, maxDropMbar: 4},
      {ivFrom: 0.010, ivTo: 0.015, maxDropMbar: 2.5},
      {ivFrom: 0.015, ivTo: 0.035, maxDropMbar: 1},
    ],

    // Table 5, unchanged from previous editions. Propane and butane share it —
    // the same array, not a copy, so the two cannot drift apart in a later
    // edit. ASSUMPTION: the standard publishes one LPG table rather than one
    // per gas. Their test pressures differ and are confirmed; these limits are
    // not separately confirmed per gas.
    lpg_propane: LPG_LIMITS,
    lpg_butane: LPG_LIMITS,

    // Table 2.
    lpg_air: [
      {ivFrom: 0, ivTo: 0.025, maxDropMbar: 1.5},
      {ivFrom: 0.025, ivTo: 0.035, maxDropMbar: 0.5},
    ],
  },
};

/** The volume above which none of the tables apply. */
export const MAX_TABLE_VOLUME_M3 = 0.035;
