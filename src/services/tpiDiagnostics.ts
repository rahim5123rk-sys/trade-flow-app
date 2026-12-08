// ============================================
// FILE: src/services/tpiDiagnostics.ts
// Capture a timed log of the analyser's raw characteristics.
//
// Purpose: the DC710 exposes a status byte and an operating-mode byte that
// GasPilot never reads, and their meaning is not in the published user manual.
// They are very likely the instrument's own "warming up / ready" flag, which
// would be a direct signal instead of inferring warm-up from the O2 value.
//
// Working that out needs real values from a real device across a power-up,
// which is what this produces: one tap, a fixed window, timestamped rows, and
// a block of text that can be pasted anywhere.
// ============================================

import {
  TPI_CHAR_CO,
  TPI_CHAR_FLUE_TEMP,
  TPI_CHAR_MODE,
  TPI_CHAR_O2,
  TPI_CHAR_PUMP_FLAG,
  TPI_CHAR_SENSOR_INFO,
  TPI_CHAR_STATUS,
  TPI_FGA_SERVICE_UUID,
} from '../types/tpiDevice';
import {readCharacteristicRaw} from './tpiBluetooth';

/** The characteristics worth sampling, in the order they appear in the log. */
const SAMPLED = [
  {key: 'STATUS', uuid: TPI_CHAR_STATUS},
  {key: 'MODE', uuid: TPI_CHAR_MODE},
  {key: 'O2', uuid: TPI_CHAR_O2},
  {key: 'CO', uuid: TPI_CHAR_CO},
  {key: 'FLUE', uuid: TPI_CHAR_FLUE_TEMP},
  {key: 'PUMP', uuid: TPI_CHAR_PUMP_FLAG},
] as const;

/** Read once at the start — it describes which sensors are fitted. */
const ONE_SHOT = [{key: 'SENSOR_INFO', uuid: TPI_CHAR_SENSOR_INFO}] as const;

export interface CaptureOptions {
  deviceId: string;
  /** How long to sample for. The warm-up is the interesting part. */
  durationMs?: number;
  intervalMs?: number;
  /** Progress callback, 0..1, for a progress bar. */
  onProgress?: (fraction: number, elapsedSeconds: number) => void;
  /** Set true to stop early. */
  shouldStop?: () => boolean;
}

/**
 * Format one sample. Shows every interpretation side by side, because which
 * one is correct is exactly what is unknown: a status byte of 0x01 and the
 * text "1" are indistinguishable once either has been "decoded".
 */
function formatValue(raw: Awaited<ReturnType<typeof readCharacteristicRaw>>): string {
  if (!raw) return 'unreadable';
  const parts = [`hex=${raw.hex || '-'}`];
  if (raw.bytes.length) parts.push(`dec=[${raw.bytes.join(',')}]`);
  if (raw.ascii !== null) parts.push(`ascii="${raw.ascii.replace(/[\r\n\t]/g, ' ').trim()}"`);
  return parts.join(' ');
}

export async function captureTpiDiagnostics({
  deviceId,
  durationMs = 90_000,
  intervalMs = 1_000,
  onProgress,
  shouldStop,
}: CaptureOptions): Promise<string> {
  const startedAt = Date.now();
  const lines: string[] = [];

  lines.push('GasPilot TPI diagnostic capture');
  lines.push(`started ${new Date(startedAt).toISOString()}`);
  lines.push(`window ${durationMs / 1000}s at ${intervalMs}ms intervals`);
  lines.push('');

  for (const {key, uuid} of ONE_SHOT) {
    lines.push(`${key}: ${formatValue(await readCharacteristicRaw(deviceId, TPI_FGA_SERVICE_UUID, uuid))}`);
  }
  lines.push('');
  lines.push('elapsed  characteristic  value');
  lines.push('-'.repeat(64));

  while (Date.now() - startedAt < durationMs) {
    if (shouldStop?.()) {
      lines.push('(stopped early)');
      break;
    }

    const elapsedMs = Date.now() - startedAt;
    const elapsed = `${String(Math.round(elapsedMs / 1000)).padStart(3, ' ')}s`;

    // Sequential rather than parallel: react-native-ble-plx serialises GATT
    // operations anyway, and interleaving them would make the timestamps lie
    // about which values were read together.
    for (const {key, uuid} of SAMPLED) {
      const raw = await readCharacteristicRaw(deviceId, TPI_FGA_SERVICE_UUID, uuid);
      lines.push(`${elapsed}  ${key.padEnd(14)}  ${formatValue(raw)}`);
    }
    lines.push('');

    onProgress?.(Math.min(elapsedMs / durationMs, 1), Math.round(elapsedMs / 1000));

    const spent = Date.now() - startedAt - elapsedMs;
    const wait = Math.max(intervalMs - spent, 0);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  lines.push(`ended ${new Date().toISOString()}`);
  onProgress?.(1, Math.round((Date.now() - startedAt) / 1000));

  return lines.join('\n');
}
