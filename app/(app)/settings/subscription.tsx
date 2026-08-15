import {Ionicons} from '@expo/vector-icons';
import {router} from 'expo-router';
import React, {useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {PurchasesPackage} from 'react-native-purchases';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {GlassIconButton} from '../../../components/GlassIconButton';
import {UI} from '../../../constants/theme';
import {useSubscription} from '../../../src/context/SubscriptionContext';
import {useAppTheme} from '../../../src/context/ThemeContext';

const PRO_FEATURES = [
  {icon: 'document-text-outline' as const, label: 'All 7 gas form types - unlimited'},
  {icon: 'infinite-outline' as const, label: 'Unlimited gas safety certificates'},
  {icon: 'receipt-outline' as const, label: 'Invoices & quotes'},
  {icon: 'person-add-outline' as const, label: 'Unlimited customers'},
  {icon: 'notifications-outline' as const, label: 'Renewal reminders'},
  {icon: 'image-outline' as const, label: 'Custom logo on documents'},
];

const PACKAGE_ORDER = ['$rc_monthly', '$rc_annual'];

type PlanMeta = {
  label: string;
  badge: string | null;
  badgeColor: string | null;
  /** Recurrence shown to the right of the price (e.g. "/ month"). */
  cadence: string;
};

function getPlanMeta(identifier: string): PlanMeta {
  switch (identifier) {
    case '$rc_monthly':
      return {label: 'Monthly', badge: null, badgeColor: null, cadence: '/ month'};
    case '$rc_annual':
      return {label: 'Annual', badge: 'Best Value', badgeColor: '#059669', cadence: '/ year'};
    default:
      return {label: identifier, badge: null, badgeColor: null, cadence: ''};
  }
}

/**
 * Returns a human-readable trial duration like "30-day" / "1-week" using
 * RevenueCat's introductory-price data. Returns null when the product has no
 * free trial attached. Required by Apple Review guideline 3.1.2(a): the trial
 * length and post-trial billing amount must be displayed unambiguously inside
 * the purchase flow.
 */
function describeTrialDuration(pkg: PurchasesPackage): string | null {
  const intro = (pkg.product as any)?.introPrice;
  if (!intro || intro.price !== 0) return null;
  const n: number = intro.periodNumberOfUnits ?? 0;
  const unit: string = (intro.periodUnit ?? '').toUpperCase();
  if (!n || !unit) return null;
  const unitLabel = (() => {
    switch (unit) {
      case 'DAY':
        return n === 1 ? 'day' : 'day';
      case 'WEEK':
        return n === 1 ? 'week' : 'week';
      case 'MONTH':
        return n === 1 ? 'month' : 'month';
      case 'YEAR':
        return n === 1 ? 'year' : 'year';
      default:
        return unit.toLowerCase();
    }
  })();
  return `${n}-${unitLabel}`;
}

export default function SubscriptionScreen() {
  const {isDark, theme} = useAppTheme();
  const {isPro, isLoading, currentOffering, isOnTrial, trialDaysLeft, purchasePackage, restorePurchases} = useSubscription();
  const insets = useSafeAreaInsets();
  const [selectedPkg, setSelectedPkg] = useState<PurchasesPackage | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleManageSubscription = () => {
    if (Platform.OS === 'ios') {
      Linking.openURL('https://apps.apple.com/account/subscriptions');
    } else {
      Linking.openURL('https://play.google.com/store/account/subscriptions');
    }
  };

  const bg = isDark ? theme.surface.base : '#F8FAFC';
  const cardBg = isDark ? theme.glass.bg : '#FFFFFF';
  const cardBorder = isDark ? theme.glass.border : '#E2E8F0';

  const sortedPackages = currentOffering?.availablePackages
    ?.filter((p) => PACKAGE_ORDER.includes(p.identifier))
    .sort((a, b) => PACKAGE_ORDER.indexOf(a.identifier) - PACKAGE_ORDER.indexOf(b.identifier)) ?? [];

  const handlePurchase = async () => {
    if (!selectedPkg) return;
    setPurchasing(true);
    try {
      await purchasePackage(selectedPkg);
      Alert.alert('Welcome to Pro!', 'You now have full access to all GasPilot features.');
    } catch (e: any) {
      if (!e?.userCancelled) {
        Alert.alert('Purchase Failed', 'Something went wrong. Please try again.');
      }
    } finally {
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    try {
      await restorePurchases();
      Alert.alert('Done', 'Purchases restored successfully.');
    } catch {
      Alert.alert('Error', 'Could not restore purchases. Please try again.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <View style={[styles.container, {backgroundColor: bg, paddingTop: insets.top}]}>
      {/* Header */}
      <View style={styles.header}>
        <GlassIconButton onPress={() => router.back()} />
        <Text style={[styles.headerTitle, {color: theme.text.title}]}>Subscription</Text>
        <View style={{width: 40}} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, {paddingBottom: insets.bottom + 32}]}>

        {/* Current Plan */}
        <Animated.View entering={FadeInDown.delay(80)} style={[styles.card, {backgroundColor: cardBg, borderColor: cardBorder}]}>
          <View style={styles.planRow}>
            <View style={[styles.planBadge, isPro ? styles.planBadgePro : styles.planBadgeStarter]}>
              <Ionicons name={isPro ? 'diamond' : 'layers-outline'} size={15} color="#fff" />
              <Text style={styles.planBadgeText}>{isPro ? (isOnTrial ? 'Pro · Trial' : 'Pro') : 'Starter'}</Text>
            </View>
            <Text style={[styles.planLabel, {color: theme.text.muted}]}>Current plan</Text>
          </View>
          <Text style={[styles.planDesc, {color: theme.text.muted}]}>
            {isOnTrial
              ? `You're on a free Pro trial. ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left — subscribe to keep these features when it ends.`
              : isPro
                ? 'You have full access to all GasPilot features.'
                : 'Upgrade to unlock unlimited certificates, invoices, team management and more.'}
          </Text>
        </Animated.View>

        {/* Features */}
        <Animated.View entering={FadeInDown.delay(160)} style={[styles.card, {backgroundColor: cardBg, borderColor: cardBorder}]}>
          <Text style={[styles.sectionTitle, {color: theme.text.title}]}>What’s included in Pro</Text>
          <View style={styles.featureList}>
            {PRO_FEATURES.map((f) => (
              <View key={f.label} style={styles.featureRow}>
                <Ionicons name="checkmark-circle" size={20} color={UI.brand.primary} />
                <Text style={[styles.featureLabel, {color: theme.text.body}]}>{f.label}</Text>
              </View>
            ))}
          </View>
        </Animated.View>

        {/* Plan Selector */}
        {!isPro && (
          <Animated.View entering={FadeInDown.delay(240)}>
            <Text style={[styles.sectionTitle, {color: theme.text.title, marginBottom: 12}]}>Choose a plan</Text>

            {isLoading ? (
              <ActivityIndicator color={UI.brand.primary} style={{marginVertical: 24}} />
            ) : sortedPackages.length === 0 ? (
              <Text style={[styles.planDesc, {color: theme.text.muted, textAlign: 'center', marginVertical: 16}]}>
                Plans unavailable - please try again later.
              </Text>
            ) : (
              sortedPackages.map((pkg) => {
                const meta = getPlanMeta(pkg.identifier);
                const isSelected = selectedPkg?.identifier === pkg.identifier;
                const trial = describeTrialDuration(pkg);
                // Apple Review 3.1.2(a): when a free trial is offered, the
                // post-trial billing amount must be displayed alongside the
                // trial copy. Build "30-day free trial, then $19.99/month".
                const note = trial
                  ? `${trial} free trial, then ${pkg.product.priceString}${meta.cadence}`
                  : meta.label === 'Annual'
                    ? `Billed yearly · save vs monthly`
                    : `Billed ${meta.cadence.replace('/ ', '').trim()}ly`;
                return (
                  <TouchableOpacity
                    key={pkg.identifier}
                    onPress={() => setSelectedPkg(pkg)}
                    style={[
                      styles.planCard,
                      {backgroundColor: cardBg, borderColor: isSelected ? UI.brand.primary : cardBorder},
                      isSelected && styles.planCardSelected,
                    ]}
                    activeOpacity={0.8}
                  >
                    <View style={styles.planCardLeft}>
                      <View style={styles.planCardTitleRow}>
                        <Text style={[styles.planCardTitle, {color: theme.text.title}]}>{meta.label}</Text>
                        {meta.badge && (
                          <View style={[styles.planCardBadge, {backgroundColor: meta.badgeColor!}]}>
                            <Text style={styles.planCardBadgeText}>{meta.badge}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.planCardNote, {color: theme.text.muted}]}>{note}</Text>
                    </View>
                    <View style={styles.planCardRight}>
                      <Text style={[styles.planCardPrice, {color: theme.text.title}]}>
                        {pkg.product.priceString}
                      </Text>
                      <Text style={[styles.planCardCadence, {color: theme.text.muted}]}>
                        {meta.cadence}
                      </Text>
                      <View style={[styles.radio, isSelected && styles.radioSelected]}>
                        {isSelected && <View style={styles.radioDot} />}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}

            <TouchableOpacity
              style={[styles.purchaseBtn, !selectedPkg && styles.purchaseBtnDisabled]}
              onPress={handlePurchase}
              disabled={!selectedPkg || purchasing}
            >
              {purchasing ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="diamond" size={18} color="#fff" />
                  <Text style={styles.purchaseBtnText}>
                    {!selectedPkg
                      ? 'Select a plan'
                      : describeTrialDuration(selectedPkg)
                        ? `Start ${describeTrialDuration(selectedPkg)} free trial`
                        : `Subscribe - ${selectedPkg.product.priceString}${getPlanMeta(selectedPkg.identifier).cadence}`}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Apple Review 3.1.2(a): explicit, prominent disclosure of trial
                length and post-trial billing inside the purchase flow. Must
                appear before the user confirms purchase and must restate the
                exact amount that will be charged. */}
            {selectedPkg ? (
              (() => {
                const trial = describeTrialDuration(selectedPkg);
                const meta = getPlanMeta(selectedPkg.identifier);
                if (trial) {
                  return (
                    <Text style={[styles.trialDisclosure, {color: theme.text.body}]}>
                      You won't be charged for the first {trial}. After your free trial ends, your Apple ID will be charged {selectedPkg.product.priceString}{meta.cadence}, and your subscription will automatically renew at that price each {meta.cadence.replace('/ ', '').trim()} until cancelled.
                    </Text>
                  );
                }
                return (
                  <Text style={[styles.trialDisclosure, {color: theme.text.body}]}>
                    Your Apple ID will be charged {selectedPkg.product.priceString}{meta.cadence} at confirmation, and your subscription will automatically renew at that price each {meta.cadence.replace('/ ', '').trim()} until cancelled.
                  </Text>
                );
              })()
            ) : null}

            <Text style={[styles.legalText, {color: theme.text.muted}]}>
              Subscriptions auto-renew unless cancelled at least 24 hours before the end of the current period. You can manage or cancel anytime in Settings → [your name] → Subscriptions. Payment is charged to your Apple ID on confirmation of purchase. Any unused portion of a free trial is forfeited when you purchase a subscription to the same plan.
            </Text>
            <View style={styles.legalLinksRow}>
              <TouchableOpacity onPress={() => router.push('/privacy-policy')}>
                <Text style={[styles.legalLink, {color: theme.text.muted}]}>Privacy Policy</Text>
              </TouchableOpacity>
              <Text style={[styles.legalLink, {color: theme.text.muted}]}> · </Text>
              <TouchableOpacity onPress={() => router.push('/terms-of-service')}>
                <Text style={[styles.legalLink, {color: theme.text.muted}]}>Terms of Use (EULA)</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        )}

        {/* Manage Subscription (Pro users) */}
        {isPro && (
          <Animated.View entering={FadeInDown.delay(240)}>
            <TouchableOpacity
              style={[styles.manageBtn, {backgroundColor: cardBg, borderColor: cardBorder}]}
              onPress={handleManageSubscription}
            >
              <Ionicons name="settings-outline" size={18} color={theme.text.title} />
              <Text style={[styles.manageBtnText, {color: theme.text.title}]}>Manage Subscription</Text>
              <Ionicons name="open-outline" size={16} color={theme.text.muted} />
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* Restore */}
        <Animated.View entering={FadeInDown.delay(320)}>
          <TouchableOpacity
            style={[styles.restoreBtn, {borderColor: cardBorder}]}
            onPress={handleRestore}
            disabled={restoring}
          >
            {restoring ? (
              <ActivityIndicator color={theme.text.muted} />
            ) : (
              <Text style={[styles.restoreBtnText, {color: theme.text.muted}]}>Restore Purchases</Text>
            )}
          </TouchableOpacity>
        </Animated.View>

        {/* Team hint - passive text only, no link (Apple policy). */}
        {isPro && (
          <Animated.View entering={FadeInDown.delay(400)}>
            <Text style={[styles.teamHint, {color: theme.text.muted}]}>
              Running a team? Additional worker seats are managed from your GasPilot account on the web.
            </Text>
          </Animated.View>
        )}

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backBtn: {width: 40, height: 40, justifyContent: 'center'},
  headerTitle: {fontSize: 18, fontWeight: '700'},
  scroll: {paddingHorizontal: 20},
  card: {borderRadius: 16, borderWidth: 1, padding: 20, marginBottom: 16},
  planRow: {flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8},
  planBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20,
  },
  planBadgeStarter: {backgroundColor: '#64748B'},
  planBadgePro: {backgroundColor: UI.brand.primary},
  planBadgeText: {color: '#fff', fontSize: 13, fontWeight: '700'},
  planLabel: {fontSize: 13},
  planDesc: {fontSize: 14, lineHeight: 20},
  sectionTitle: {fontSize: 16, fontWeight: '700', marginBottom: 16},
  featureList: {gap: 12},
  featureRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  featureLabel: {fontSize: 14},
  planCard: {
    borderRadius: 14, borderWidth: 2,
    padding: 16, marginBottom: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  planCardSelected: {borderWidth: 2},
  planCardLeft: {flex: 1},
  planCardTitleRow: {flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4},
  planCardTitle: {fontSize: 16, fontWeight: '700'},
  planCardBadge: {paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10},
  planCardBadgeText: {color: '#fff', fontSize: 11, fontWeight: '700'},
  planCardNote: {fontSize: 13, lineHeight: 18},
  planCardRight: {alignItems: 'flex-end', gap: 4},
  planCardPrice: {fontSize: 18, fontWeight: '800'},
  planCardCadence: {fontSize: 11, fontWeight: '600', marginTop: -2, marginBottom: 4},
  radio: {
    width: 22, height: 22, borderRadius: 11,
    borderWidth: 2, borderColor: '#CBD5E1',
    alignItems: 'center', justifyContent: 'center',
  },
  radioSelected: {borderColor: UI.brand.primary},
  radioDot: {width: 11, height: 11, borderRadius: 6, backgroundColor: UI.brand.primary},
  purchaseBtn: {
    backgroundColor: UI.brand.primary,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 16, borderRadius: 14, marginTop: 4, marginBottom: 12,
  },
  purchaseBtnDisabled: {opacity: 0.5},
  purchaseBtnText: {color: '#fff', fontSize: 16, fontWeight: '700'},
  restoreBtn: {alignItems: 'center', paddingVertical: 14, borderRadius: 14, borderWidth: 1},
  restoreBtnText: {fontSize: 14, fontWeight: '600'},
  manageBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 16, borderRadius: 14, borderWidth: 1, marginBottom: 12,
  },
  manageBtnText: {fontSize: 15, fontWeight: '600'},
  trialDisclosure: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    marginTop: 2,
    marginBottom: 14,
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  legalText: {fontSize: 11, lineHeight: 16, marginTop: 4, marginBottom: 12, textAlign: 'center'},
  legalLinksRow: {flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 12},
  legalLink: {fontSize: 12, textDecorationLine: 'underline'},
  teamHint: {fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 20, paddingHorizontal: 24},
  teamLinkWrap: {alignItems: 'center', marginTop: 8},
  teamLink: {fontSize: 13, fontWeight: '700', textDecorationLine: 'underline'},
});
