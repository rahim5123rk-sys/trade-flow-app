// Celebratory modal shown when a user earns a milestone gift. The gift itself
// (a Pro trial extension) is granted *before* this is shown — the modal is
// purely the "thanks for being a power user" moment.
//
// Kept deliberately small and self-contained so it can be rendered on any
// screen by passing the granted Milestone.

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
import type { Milestone } from '../src/services/milestoneGift';

type Props = {
  visible: boolean;
  milestone: Milestone | null;
  onDismiss: () => void;
};

export default function MilestoneGiftModal({ visible, milestone, onDismiss }: Props) {
  const { theme, isDark } = useAppTheme();

  useEffect(() => {
    if (visible && milestone) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  }, [visible, milestone]);

  if (!milestone) return null;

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
          <Animated.View entering={ZoomIn.duration(260).delay(60)} style={s.giftRing}>
            <Ionicons name="gift" size={42} color="#fff" />
          </Animated.View>

          <Text style={[s.title, isDark && { color: theme.text.title }]}>{milestone.title}</Text>
          <Text style={[s.message, isDark && { color: theme.text.body }]}>{milestone.message}</Text>

          <View style={s.pill}>
            <Ionicons name="diamond" size={14} color="#fff" />
            <Text style={s.pillText}>+{milestone.days} days Pro</Text>
          </View>

          <TouchableOpacity onPress={onDismiss} style={s.cta} activeOpacity={0.85}>
            <Text style={s.ctaText}>Thanks!</Text>
            <Ionicons name="arrow-forward" size={20} color="#fff" style={{ marginLeft: 8 }} />
          </TouchableOpacity>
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
    maxWidth: 380,
    backgroundColor: '#fff',
    borderRadius: 24,
    paddingHorizontal: 24,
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
  giftRing: {
    width: 84,
    height: 84,
    borderRadius: 24,
    backgroundColor: UI.brand.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    shadowColor: UI.brand.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: UI.text.title,
    marginBottom: 10,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  message: {
    fontSize: 15,
    color: UI.text.body,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 18,
    fontWeight: '500',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: UI.brand.primary,
    marginBottom: 22,
  },
  pillText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
    letterSpacing: 0.2,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 26,
    borderRadius: 14,
    backgroundColor: UI.brand.primary,
    minWidth: 160,
  },
  ctaText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
});
