import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {Platform} from 'react-native';
import Purchases, {CustomerInfo, LOG_LEVEL, PurchasesOffering, PurchasesPackage} from 'react-native-purchases';
import {supabase} from '../config/supabase';
import {useAuth} from './AuthContext';
import {resolveIsPro, supabaseSaysProAndNotExpired, type SupabaseProState} from './subscriptionRules';
import {logMetaPurchase} from '../services/metaAds';

const PRO_CACHE_PREFIX = '@gaspilot_is_pro_cached:';

// Module-scoped RevenueCat identity state. Purchases.configure() is a no-op
// after the first call, so account switches must go through Purchases.logIn().
let rcConfigured = false;
let rcCurrentUserId: string | null = null;

type SeatTier = 'duo' | 'team' | 'crew' | 'fleet' | null;

type SubscriptionContextType = {
  isPro: boolean;
  isLoading: boolean;
  seatLimit: number;
  seatTier: SeatTier;
  stripeStatus: string | null;
  currentOffering: PurchasesOffering | null;
  /** True while the in-app 7-day trial / gift extension is active. */
  isOnTrial: boolean;
  /** Days remaining on the in-app trial (0 if not on trial). */
  trialDaysLeft: number;
  purchasePackage: (pkg: PurchasesPackage) => Promise<void>;
  restorePurchases: () => Promise<void>;
};

const SubscriptionContext = createContext<SubscriptionContextType>({
  isPro: false,
  isLoading: true,
  seatLimit: 0,
  seatTier: null,
  stripeStatus: null,
  currentOffering: null,
  isOnTrial: false,
  trialDaysLeft: 0,
  purchasePackage: async () => { },
  restorePurchases: async () => { },
});

export const SEAT_TIER_LABELS: Record<Exclude<SeatTier, null>, string> = {
  duo: 'Duo',
  team: 'Team',
  crew: 'Crew',
  fleet: 'Fleet',
};

function getSubscriptionType(info: CustomerInfo): string | null {
  const active = info.entitlements.active['pro'];
  if (!active) return null;
  const id = active.productIdentifier ?? '';
  if (id.includes('annual')) return 'annual';
  if (id.includes('lifetime')) return 'lifetime';
  return 'monthly';
}

export function SubscriptionProvider({children}: {children: React.ReactNode}) {
  const {session, userProfile} = useAuth();
  const [isPro, setIsPro] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [seatLimit, setSeatLimit] = useState(0);
  const [seatTier, setSeatTier] = useState<SeatTier>(null);
  const [stripeStatus, setStripeStatus] = useState<string | null>(null);
  const [currentOffering, setCurrentOffering] = useState<PurchasesOffering | null>(null);
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(null);

  // The RevenueCat listener below is registered once per user, so it closes
  // over whatever `isPro` was at that moment. Read the live value through a ref
  // instead of the stale capture.
  const isProRef = useRef(isPro);
  useEffect(() => {isProRef.current = isPro;}, [isPro]);

  const userId = session?.user?.id ?? null;
  const proCacheKey = userId ? `${PRO_CACHE_PREFIX}${userId}` : null;

  // User-scoped cache restore on user change (no cross-account leak).
  useEffect(() => {
    if (!proCacheKey) {
      setIsPro(false);
      return;
    }
    AsyncStorage.getItem(proCacheKey).then((cached) => {
      if (cached === 'true') setIsPro(true);
      else if (cached === 'false') setIsPro(false);
    }).catch(() => { });
  }, [proCacheKey]);

  const updateIsPro = useCallback((value: boolean) => {
    setIsPro(value);
    if (proCacheKey) {
      AsyncStorage.setItem(proCacheKey, value ? 'true' : 'false').catch(() => { });
    }
  }, [proCacheKey]);

  // Sync admin's RevenueCat state to Supabase so workers see it via their profile.
  // Active admin overrides take precedence - never overwrite tier/expires for
  // an override (admin's own row OR any worker row in the company).
  //
  // Downgrades are owned by the RevenueCat webhook. The client only writes
  // upgrades (active 'pro' entitlement present). When RC info lacks an active
  // entitlement we leave tier/expires alone and just refresh the RC identity,
  // so a transient empty CustomerInfo (e.g. fresh install before receipt
  // validation) cannot flip a real Pro user back to 'starter'.
  const syncToSupabase = useCallback(
    async (info: CustomerInfo) => {
      if (!userId) return;
      const active = info.entitlements.active['pro'];

      const {data: self} = await supabase
        .from('profiles')
        .select('admin_override, admin_override_expires_at')
        .eq('id', userId)
        .maybeSingle();
      const selfOverrideActive = self?.admin_override && (
        !self.admin_override_expires_at
        || new Date(self.admin_override_expires_at as string).getTime() > Date.now()
      );

      if (!active || selfOverrideActive) {
        // No confirmed upgrade signal, or this user has an admin override.
        // Just refresh the RC identity so the webhook can find this profile.
        await supabase
          .from('profiles')
          .update({revenuecat_user_id: info.originalAppUserId})
          .eq('id', userId);
        return;
      }

      const subType = getSubscriptionType(info);
      const expiresAt = subType === 'lifetime' ? null : (active.expirationDate ?? null);

      await supabase
        .from('profiles')
        .update({
          subscription_tier: 'pro',
          subscription_type: subType,
          subscription_expires_at: expiresAt,
          revenuecat_user_id: info.originalAppUserId,
        })
        .eq('id', userId);

      // Mirror admin's Pro upgrade to workers without an admin override.
      // Downgrades for the whole company are still owned by the webhook.
      if (userProfile?.company_id) {
        await supabase
          .from('profiles')
          .update({subscription_tier: 'pro'})
          .eq('company_id', userProfile.company_id)
          .neq('id', userId)
          .eq('admin_override', false);
      }
    },
    [userId, userProfile?.company_id],
  );

  useEffect(() => {
    if (!userId) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    let listenerFn: ((info: CustomerInfo) => void) | null = null;

    const readSupabaseProState = async (): Promise<SupabaseProState> => {
      const {data} = await supabase
        .from('profiles')
        .select('subscription_tier, subscription_expires_at, trial_ends_at')
        .eq('id', userId!)
        .maybeSingle();
      const trialEnds = (data?.trial_ends_at as string | null) ?? null;
      // Keep the React state in sync so UI badges (trial days left) update.
      setTrialEndsAt(trialEnds);
      return {
        tier: (data?.subscription_tier as 'pro' | 'starter' | undefined) ?? null,
        expiresAt: (data?.subscription_expires_at as string | null) ?? null,
        trialEndsAt: trialEnds,
      };
    };

    const run = async () => {
      // 1. Authoritative fast path: read subscription_tier from Supabase.
      //    The RevenueCat webhook writes this for every account (admin + workers),
      //    so this works regardless of role and without touching the RC SDK.
      try {
        const {data} = await supabase
          .from('profiles')
          .select('subscription_tier, subscription_expires_at, trial_ends_at')
          .eq('id', userId)
          .maybeSingle();
        // No row back (RLS blip, replication lag) → keep whatever the cache
        // says rather than presenting a paying user as downgraded.
        if (!cancelled && data) {
          const supabaseState: SupabaseProState = {
            tier: (data.subscription_tier as 'pro' | 'starter' | undefined) ?? null,
            expiresAt: (data.subscription_expires_at as string | null) ?? null,
            trialEndsAt: (data.trial_ends_at as string | null) ?? null,
          };
          setTrialEndsAt(supabaseState.trialEndsAt);
          // Goes through resolveIsPro like every other path. This used to
          // inline its own expiry check, which skipped the renewal grace and
          // flipped the user to Starter the moment a renewal webhook ran late.
          updateIsPro(resolveIsPro({
            rcHasPro: false,
            supabase: supabaseState,
            previousIsPro: isProRef.current,
          }));
        }
      } catch (e) {
        console.warn('[Subscription] Profile tier check failed:', e);
      }

      // 1b. Company seat tier (Stripe-managed). Writable only by stripe-webhook.
      if (userProfile?.company_id) {
        try {
          const {data: company} = await supabase
            .from('companies')
            .select('worker_seat_limit, stripe_status, stripe_seat_tier')
            .eq('id', userProfile.company_id)
            .maybeSingle();
          if (!cancelled && company) {
            setSeatLimit(company.worker_seat_limit ?? 0);
            setStripeStatus((company.stripe_status as string) ?? null);
            const tier = company.stripe_seat_tier as SeatTier;
            setSeatTier(tier ?? null);
          }
        } catch (e) {
          console.warn('[Subscription] Company seat check failed:', e);
        }
      }

      if (cancelled) return;
      setIsLoading(false);

      // 2. Web: no RC SDK available.
      if (Platform.OS === 'web') return;

      // 3. Workers never need to hit RevenueCat - their tier is webhook-synced.
      if (userProfile?.role === 'worker') return;

      // 4. Admin (or unknown role yet): configure RC and reconcile.
      const iosKey = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? '';
      const androidKey = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '';
      const apiKey = Platform.OS === 'ios' ? iosKey : androidKey;
      if (!apiKey || apiKey.includes('xxxx')) return;

      try {
        if (!rcConfigured) {
          Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN);
          Purchases.configure({apiKey, appUserID: userId});
          rcConfigured = true;
          rcCurrentUserId = userId;
        } else if (rcCurrentUserId !== userId) {
          // Account switch on the same device - re-identify with RC.
          await Purchases.logIn(userId);
          rcCurrentUserId = userId;
        }

        listenerFn = (info: CustomerInfo) => {
          if (cancelled) return;
          const hasPro = typeof info.entitlements.active['pro'] !== 'undefined';
          void (async () => {
            const supabaseState = await readSupabaseProState();
            if (cancelled) return;
            updateIsPro(resolveIsPro({
              rcHasPro: hasPro,
              supabase: supabaseState,
              previousIsPro: isProRef.current,
            }));
          })();
          void syncToSupabase(info);
        };
        Purchases.addCustomerInfoUpdateListener(listenerFn);

        const [info, offerings] = await Promise.all([
          Purchases.getCustomerInfo(),
          Purchases.getOfferings(),
        ]);
        if (cancelled) return;

        const hasProFromRC = typeof info.entitlements.active['pro'] !== 'undefined';
        const supabaseState = await readSupabaseProState();
        if (cancelled) return;
        // Rule: RC may upgrade Standard→Pro but may never downgrade - Supabase
        // (webhook-synced) is authoritative for the no-Pro answer.
        updateIsPro(resolveIsPro({
          rcHasPro: hasProFromRC,
          supabase: supabaseState,
          previousIsPro: isProRef.current,
        }));
        setCurrentOffering(offerings.current);
        await syncToSupabase(info);
      } catch (e) {
        console.warn('[Subscription] RevenueCat init error:', e);
      }
    };

    run();

    return () => {
      cancelled = true;
      if (listenerFn) Purchases.removeCustomerInfoUpdateListener(listenerFn);
    };
  }, [userId, userProfile?.role, syncToSupabase, updateIsPro]);

  const purchasePackage = useCallback(async (pkg: PurchasesPackage) => {
    const {customerInfo} = await Purchases.purchasePackage(pkg);
    const nowPro = typeof customerInfo.entitlements.active['pro'] !== 'undefined';
    updateIsPro(nowPro);
    await syncToSupabase(customerInfo);
    // Report the conversion to Meta for ad-campaign optimisation (SKAdNetwork).
    if (nowPro) {
      logMetaPurchase(pkg.product.price, pkg.product.currencyCode, {
        fb_content_id: pkg.product.identifier,
        fb_content_type: 'subscription',
      });
    }
  }, [syncToSupabase, updateIsPro]);

  // Worker seats are sold on the web via Stripe (gaspilotapp.com/team).
  // iOS IAP intentionally does not offer a seat product.

  const restorePurchases = useCallback(async () => {
    // Workers and web have no RC SDK - their source of truth is the profile
    // row, which the webhook keeps in sync. Re-read it and we're done.
    const readSupabaseProState = async (): Promise<SupabaseProState> => {
      if (!userId) return {tier: null, expiresAt: null, trialEndsAt: null};
      const {data} = await supabase
        .from('profiles')
        .select('subscription_tier, subscription_expires_at, trial_ends_at')
        .eq('id', userId)
        .maybeSingle();
      const trialEnds = (data?.trial_ends_at as string | null) ?? null;
      setTrialEndsAt(trialEnds);
      return {
        tier: (data?.subscription_tier as 'pro' | 'starter' | undefined) ?? null,
        expiresAt: (data?.subscription_expires_at as string | null) ?? null,
        trialEndsAt: trialEnds,
      };
    };

    if (Platform.OS === 'web' || userProfile?.role === 'worker' || !rcConfigured) {
      const supabaseState = await readSupabaseProState();
      updateIsPro(supabaseSaysProAndNotExpired(supabaseState));
      return;
    }

    const info = await Purchases.restorePurchases();
    const rcHasPro = typeof info.entitlements.active['pro'] !== 'undefined';
    // Combine RC + Supabase so a transient empty RC response can't strip a
    // user of Pro when the webhook has already confirmed their purchase.
    const supabaseState = await readSupabaseProState();
    updateIsPro(resolveIsPro({
      rcHasPro,
      supabase: supabaseState,
      previousIsPro: isProRef.current,
    }));
    await syncToSupabase(info);
  }, [syncToSupabase, updateIsPro, userId, userProfile?.role]);

  // Derive trial state on every render so countdown badges update naturally.
  const trialMsLeft = trialEndsAt ? new Date(trialEndsAt).getTime() - Date.now() : 0;
  const isOnTrial = trialMsLeft > 0;
  const trialDaysLeft = isOnTrial ? Math.ceil(trialMsLeft / (24 * 60 * 60 * 1000)) : 0;

  return (
    <SubscriptionContext.Provider value={{isPro, isLoading, seatLimit, seatTier, stripeStatus, currentOffering, isOnTrial, trialDaysLeft, purchasePackage, restorePurchases}}>
      {children}
    </SubscriptionContext.Provider>
  );
}

export const useSubscription = () => useContext(SubscriptionContext);
