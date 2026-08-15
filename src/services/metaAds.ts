import { Platform } from 'react-native';

/**
 * Meta (Facebook) ad-attribution events via react-native-fbsdk-next.
 *
 * We run in SKAdNetwork-only mode: no IDFA, no ATT prompt, NSPrivacyTracking
 * stays false (see app.json). The SDK auto-logs install/session events; these
 * helpers log the conversions that matter for ad optimisation.
 *
 * The SDK is native-only, so we lazy-require it and no-op on web or if the SDK
 * isn't available (e.g. Expo Go). Calls never throw.
 */

type Params = Record<string, string | number>;

function getLogger(): typeof import('react-native-fbsdk-next').AppEventsLogger | null {
  if (Platform.OS === 'web') return null;
  try {
    // Lazy require so web bundles / Expo Go don't crash on the native module.
    return require('react-native-fbsdk-next').AppEventsLogger;
  } catch {
    return null;
  }
}

/** Generic event passthrough for any standard or custom Meta event. */
export function logMetaEvent(name: string, params?: Params): void {
  try {
    getLogger()?.logEvent(name, params as any);
  } catch {
    /* attribution must never break app flow */
  }
}

/** Fired when a user completes sign-up — a key top-of-funnel ad conversion. */
export function logMetaRegistration(method = 'email'): void {
  try {
    getLogger()?.logEvent('fb_mobile_complete_registration', {
      fb_registration_method: method,
    } as any);
  } catch {
    /* noop */
  }
}

/**
 * Fired on a successful subscription purchase — the conversion Meta optimises
 * campaigns against. Amount is the price paid; currency is the ISO code.
 */
export function logMetaPurchase(
  amount: number,
  currency: string,
  params?: Params,
): void {
  try {
    const logger = getLogger();
    if (!logger || !isFinite(amount) || amount <= 0 || !currency) return;
    logger.logPurchase(amount, currency, params as any);
  } catch {
    /* noop */
  }
}
