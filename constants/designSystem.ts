// ──────────────────────────────────────────────────────────────
// Shared visual design system.
//
// One accent (brand blue), neutral-grey iconography, a strict
// three-tier button hierarchy, one corner radius, and genuine
// status colours only. Screens should reach for these instead of
// scattering blue/orange/purple/green accents.
// ──────────────────────────────────────────────────────────────

export const DS = {
  // Single corner radius for every card and button.
  radius: 12,

  // The ONE accent. Reserved for the single primary action per
  // screen and small interactive accents only.
  accent: '#2563EB',
  accentText: '#FFFFFF',

  // All section-header / detail-row icons use this neutral grey.
  iconNeutral: '#9CA3AF',

  // Button tiers -------------------------------------------------
  // Primary   → accent fill, white text (see accent above)
  // Secondary → dark grey fill, white text, no border
  // Tertiary  → plain text, grey, no fill / border
  secondaryBg: '#1F2937',
  secondaryText: '#FFFFFF',
  tertiaryText: '#9CA3AF',

  // Genuine status colours only — never for icons/buttons/decor.
  success: '#16A34A', // Safe badge, delivery success
  warning: '#F59E0B', // due within 30 days
  danger: '#DC2626', // overdue / destructive
} as const;

export type DueTone = 'normal' | 'soon' | 'overdue';

/**
 * A "Next due" date is only a warning when it's actually near.
 * Default (normal) until within 30 days (soon → amber), red once
 * overdue. A date 12 months away is not a warning.
 */
export function dueDateTone(value?: string | null): DueTone {
  if (!value) return 'normal';
  const due = new Date(value);
  if (Number.isNaN(due.getTime())) return 'normal';
  const days = Math.ceil((due.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return 'overdue';
  if (days <= 30) return 'soon';
  return 'normal';
}

/** Resolve a due-date tone to a text colour, given the theme's default. */
export function dueDateColor(value: string | null | undefined, defaultColor: string): string {
  const tone = dueDateTone(value);
  if (tone === 'overdue') return DS.danger;
  if (tone === 'soon') return DS.warning;
  return defaultColor;
}
