// Welcome popup shown the first time a freshly-registered admin lands on the
// dashboard. Celebrates the 7-day Pro trial they just received.
// Triggered via the SHOW_TRIAL_WELCOME_KEY AsyncStorage flag set in register.

import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import React, { useEffect } from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { UI } from '../constants/theme';
import { useAppTheme } from '../src/context/ThemeContext';

type Props = {
  visible: boolean;
  /** Days left on their fresh trial. Defaults to 7 for new sign-ups. */
  daysLeft?: number;
  onDismiss: () => void;
};

const PERKS = [
  { icon: 'infinite-outline' as const, label: 'Unlimited gas safety certificates' },
  { icon: 'document-text-outline' as const, label: 'All 7 gas form types' },
  { icon: 'receipt-outline' as const, label: 'Invoices & quotes' },
  { icon: 'notifications-outline' as const, label: 'Renewal reminders' },
];

export default function WelcomeTrialModal({ visible, daysLeft = 7, onDismiss }: Props) {
  const { theme, isDark } = useAppTheme();

  useEffect(() => {
    if (visible) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  }, [visible]);

  return (
    <Modal transparent animationType="fade" visible={visible} statusBarTranslucent>
      <View style={s.backdrop}>
        {Platform.OS === 'ios' ? (
          <BlurView
            tint={isDark ? 'dark' : 'systemThinMaterialLight'}
            intensity={45}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} />
        )}

        <Animated.View
          entering={FadeInDown.duration(220)}
          style={[s.card, isDark && { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}
        >
          <Animated.View entering={ZoomIn.duration(260).delay(60)} style={s.iconRing}>
            <Ionicons name="diamond" size={42} color="#fff" />
          </Animated.View>

          <Text style={[s.title, isDark && { color: theme.text.title }]}>You've got Pro free for {daysLeft} days</Text>
          <Text style={[s.message, isDark && { color: theme.text.body }]}>
            Welcome to GasPilot. Everything below is yours until then — no card needed.
          </Text>

          <View style={s.perks}>
            {PERKS.map((p) => (
              <View key={p.label} style={s.perkRow}>
                <Ionicons name={p.icon} size={18} color={UI.brand.primary} />
                <Text style={[s.perkLabel, isDark && { color: theme.text.body }]}>{p.label}</Text>
              </View>
            ))}
          </View>

          <TouchableOpacity onPress={onDismiss} style={s.cta} activeOpacity={0.85}>
            <Text style={s.ctaText}>Let's go</Text>
            <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 8 }} />
          </TouchableOpacity>

          <Text style={[s.footnote, isDark && { color: theme.text.muted }]}>
            After your trial ends, you'll switch to the free Starter plan unless you subscribe.
          </Text>
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#fff',
    borderRadius: 24,
    paddingHorizontal: 26,
    paddingTop: 28,
    paddingBottom: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 14,
  },
  iconRing: {
    width: 88,
    height: 88,
    borderRadius: 26,
    backgroundColor: UI.brand.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    shadowColor: UI.brand.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: UI.text.title,
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: -0.4,
    lineHeight: 30,
  },
  message: {
    fontSize: 15,
    color: UI.text.body,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 18,
    fontWeight: '500',
  },
  perks: {
    width: '100%',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 4,
    marginBottom: 18,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  perkLabel: {
    fontSize: 14,
    color: UI.text.body,
    fontWeight: '600',
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 14,
    backgroundColor: UI.brand.primary,
    minWidth: 180,
  },
  ctaText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  footnote: {
    fontSize: 12,
    color: UI.text.muted,
    textAlign: 'center',
    marginTop: 14,
    lineHeight: 17,
  },
});
