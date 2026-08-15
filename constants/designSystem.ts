// ──────────────────────────────────────────────────────────────
// Shared visual design system.
//
// One accent (brand blue), status colours only on status elements,
// a strict three-tier button hierarchy, one radius set, tabular
// numerals for figures, and a single section-header treatment.
//
// Theme-aware: colour constants below are the LIGHT-theme values
// from the spec; helpers that take `isDark` return sensible dark
// equivalents so nothing looks wrong in either mode.
// ──────────────────────────────────────────────────────────────

import type {TextStyle} from 'react-native';

export const DS = {
  // ── Radii (one set everywhere) ──
  radiusCard: 14,
  radius: 12, // buttons / inputs
  radiusPill: 999,

  // ── The one accent ──
  accent: '#2563EB',
  accentText: '#FFFFFF',

  // ── Neutrals ──
  textPrimary: '#111827', // near-black primary text
  textSecondary: '#6B7280', // secondary / captions
  iconNeutral: '#9CA3AF', // decorative / detail-row icons
  border: '#E5E7EB', // hairline
  surface: '#FFFFFF',
  secondaryFillLight: '#F3F4F6', // light-grey secondary button / unselected pill

  // ── Genuine status colours only ──
  success: '#059669', // paid / complete / safe / delivered
  warning: '#D97706', // pending / unpaid / due-soon
  danger: '#DC2626', // overdue / failed

  // ── Back-compat aliases (older callers) ──
  secondaryBg: '#F3F4F6',
  secondaryText: '#111827',
  tertiaryText: '#6B7280',
} as const;

/** Theme-aware secondary button fill + text. */
export function secondaryColors(isDark: boolean): {bg: string; text: string} {
  return isDark
    ? {bg: '#2C2C2E', text: '#F2F2F7'}
    : {bg: DS.secondaryFillLight, text: DS.textPrimary};
}

/** Uppercase 11px section header, identical on every screen. */
export const sectionHeader: TextStyle = {
  fontSize: 11,
  fontWeight: '700',
  letterSpacing: 0.8,
  textTransform: 'uppercase',
  color: DS.textSecondary,
};

/** Apply to every currency / date / reference / phone figure. */
export const tabular: TextStyle = {fontVariant: ['tabular-nums']};

// ── Status → pill colour mapping ───────────────────────────────

export type StatusKind = 'draft' | 'info' | 'pending' | 'success' | 'danger';

const STATUS_LABEL_MAP: Record<string, StatusKind> = {
  draft: 'draft',
  sent: 'info',
  'in progress': 'info',
  in_progress: 'info',
  accepted: 'success',
  pending: 'pending',
  unpaid: 'pending',
  overdue: 'danger',
  declined: 'danger',
  failed: 'danger',
  cancelled: 'draft',
  paid: 'success',
  complete: 'success',
  completed: 'success',
  safe: 'success',
};

/** Resolve a free-text status label to a pill kind. */
export function statusKind(label: string): StatusKind {
  return STATUS_LABEL_MAP[label.trim().toLowerCase()] ?? 'info';
}

/** Solid fill colour for a status kind (used when a pill is selected/active). */
export function statusFill(kind: StatusKind): string {
  switch (kind) {
    case 'draft':
      return DS.textSecondary; // #6B7280
    case 'pending':
      return DS.warning;
    case 'success':
      return DS.success;
    case 'danger':
      return DS.danger;
    case 'info':
    default:
      return DS.accent;
  }
}

// ── Formatting helpers ─────────────────────────────────────────

/** £6,315.00 — always two decimals, thousands separator. */
export function fmtCurrency(n: number | null | undefined): string {
  const value = Number.isFinite(n as number) ? (n as number) : 0;
  return `£${value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Written date: "3 Jul 2026". Accepts Date, ISO string, or ms. */
export function formatDateWritten(value: Date | string | number | null | undefined): string {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// ── Due-date tone (a far-future date is not a warning) ──────────

export type DueTone = 'normal' | 'soon' | 'overdue';

export function dueDateTone(value?: string | number | Date | null): DueTone {
  if (value == null || value === '') return 'normal';
  const due = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(due.getTime())) return 'normal';
  const days = Math.ceil((due.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return 'overdue';
  if (days <= 30) return 'soon';
  return 'normal';
}

/** Resolve a due date to a colour, given the theme's default text colour. */
export function dueDateColor(value: string | number | Date | null | undefined, defaultColor: string): string {
  const tone = dueDateTone(value);
  if (tone === 'overdue') return DS.danger;
  if (tone === 'soon') return DS.warning;
  return defaultColor;
}
