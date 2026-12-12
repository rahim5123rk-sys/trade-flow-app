import type {TightnessTables} from './tightnessTest';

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
// Still missing, and the reason this file does not yet carry meterVolume or
// pipeVolumePerMetre: the Installation Volume figures (the standard's Table 1).
// Without them the Installation Volume cannot be calculated, and the engine
// will return 'outside_tables' rather than guess.

export const IGEM_UP_1B_EDITION_4: TightnessTables = {
  source:
    'IGEM/UP/1B Edition 4, Tables 2, 3 and 5, as published by Registered Gas '
    + 'Engineer; LPG corroborated against Gas Safe Register ISU 133 Ed 2 '
    + '(15 April 2026). Transcribed 12 December 2026.',

  // Not yet confirmed from the standard, and not needed for a verdict — the
  // engine reports it for the record only.
  testPressureMbar: {},

  // The standard's Table 1. Not transcribed yet.
  meterVolume: {},
  pipeVolumePerMetre: {},

  permissibleLimits: {
    // Table 3.
    natural_gas: [
      {ivFrom: 0, ivTo: 0.005, maxDropMbar: 8},
      {ivFrom: 0.005, ivTo: 0.010, maxDropMbar: 4},
      {ivFrom: 0.010, ivTo: 0.015, maxDropMbar: 2.5},
      {ivFrom: 0.015, ivTo: 0.035, maxDropMbar: 1},
    ],

    // Table 5, unchanged from previous editions.
    lpg: [
      {ivFrom: 0, ivTo: 0.0025, maxDropMbar: 2},
      {ivFrom: 0.0025, ivTo: 0.005, maxDropMbar: 1},
      {ivFrom: 0.005, ivTo: 0.01, maxDropMbar: 0.5},
      {ivFrom: 0.01, ivTo: 0.035, maxDropMbar: null, noPerceptibleMovement: true},
    ],

    // Table 2.
    lpg_air: [
      {ivFrom: 0, ivTo: 0.025, maxDropMbar: 1.5},
      {ivFrom: 0.025, ivTo: 0.035, maxDropMbar: 0.5},
    ],
  },
};

/** The volume above which none of the tables apply. */
export const MAX_TABLE_VOLUME_M3 = 0.035;
