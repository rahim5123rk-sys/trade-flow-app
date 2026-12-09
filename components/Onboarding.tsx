// ============================================
// FILE: components/Onboarding.tsx
// First-run walkthrough - designed for older users.
// Bigger fonts, animated gesture demos, clearer arrows.
// ============================================

import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    Modal,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Animated, {
    Easing,
    FadeIn,
    FadeInDown,
    FadeInUp,
    FadeOut,
    ZoomIn,
    cancelAnimation,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { UI } from '../constants/theme';
import { useAppTheme } from '../src/context/ThemeContext';

// ─── Types ─────────────────────────────────
export type OnboardingDemo = 'swipe-right' | 'swipe-left' | 'tap' | 'pull-down';

export interface OnboardingTip {
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** Where the card should appear on screen */
  position?: 'top' | 'center' | 'bottom';
  /** Where the arrow points relative to the card */
  arrowDirection?: 'up' | 'down' | 'none';
  /**
   * Which part of the screen the arrow sits over.
   *
   * An arrow was previously always centred, so every one of them pointed at
   * the middle of the screen whatever it was describing — a gear icon in the
   * top-right got an arrow aimed at empty space. Use this only when the thing
   * being pointed at is at a fixed position: a header button, a tab bar item,
   * a row of quick actions. For anything inside a scrolling list there is no
   * honest place to put an arrow, so use arrowDirection: 'none' and name the
   * row in the description instead.
   */
  arrowAlign?: 'left' | 'center' | 'right';
  /** Accent colour for the icon ring */
  accent?: string;
  /** Optional animated demo shown above the title */
  demo?: OnboardingDemo;
  /** Optional plain-language hint shown under the description (smaller print) */
  hint?: string;
}

interface OnboardingProps {
  /** Unique key - used to store "has seen" flag in AsyncStorage */
  screenKey: string;
  tips: OnboardingTip[];
  /** Called when the walkthrough finishes or is skipped */
  onComplete?: () => void;
}

// ─── Storage helpers ───────────────────────
const storageKey = (k: string) => `@onboarding_seen_${k}`;

export const resetOnboarding = async (screenKey: string) => {
  await AsyncStorage.removeItem(storageKey(screenKey));
};

export const resetAllOnboarding = async () => {
  const keys = await AsyncStorage.getAllKeys();
  const onboardingKeys = keys.filter((k) => k.startsWith('@onboarding_seen_'));
  if (onboardingKeys.length > 0) await AsyncStorage.multiRemove(onboardingKeys);
};

// ─── Big animated arrow that points at a target ─
const BigArrow = ({
  direction,
  accent,
  align = 'center',
}: {
  direction: string;
  accent: string;
  align?: 'left' | 'center' | 'right';
}) => {
  const offset = useSharedValue(0);

  useEffect(() => {
    offset.value = withRepeat(
      withSequence(
        withTiming(direction === 'up' ? -8 : 8, { duration: 600, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 600, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
    );
    return () => cancelAnimation(offset);
  }, [direction, offset]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.value }],
  }));

  if (direction === 'none' || (direction !== 'up' && direction !== 'down')) return null;

  const isUp = direction === 'up';

  return (
    <Animated.View
      entering={FadeIn.delay(150).duration(250)}
      style={[
        bigArrowStyles.wrap,
        align === 'left' ? bigArrowStyles.left
          : align === 'right' ? bigArrowStyles.right
          : bigArrowStyles.center,
        isUp ? { marginBottom: 12 } : { marginTop: 12 },
        animatedStyle,
      ]}
    >
      <Ionicons
        name={isUp ? 'arrow-up' : 'arrow-down'}
        size={42}
        color={accent}
      />
    </Animated.View>
  );
};

const bigArrowStyles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
  },
  // Inset from the edge by roughly half a header button, so the arrow sits
  // under the thing it is pointing at rather than in the corner.
  left: { alignSelf: 'flex-start', marginLeft: 28 },
  center: { alignSelf: 'center' },
  right: { alignSelf: 'flex-end', marginRight: 28 },
});

// ─── Animated swipe / tap demo ─────────────
const GestureDemo = ({ kind, accent }: { kind: OnboardingDemo; accent: string }) => {
  const cardX = useSharedValue(0);
  const fingerX = useSharedValue(0);
  const fingerY = useSharedValue(0);
  const fingerOpacity = useSharedValue(0);
  const fingerScale = useSharedValue(1);

  useEffect(() => {
    const distance = 86;
    const sign = kind === 'swipe-left' ? -1 : 1;

    if (kind === 'swipe-right' || kind === 'swipe-left') {
      // Finger appears, drags card sideways, snaps back.
      fingerX.value = -sign * 20;
      cardX.value = 0;
      fingerOpacity.value = 0;
      fingerScale.value = 1;

      const loop = () => {
        fingerOpacity.value = withSequence(
          withTiming(1, { duration: 240 }),
          withDelay(1400, withTiming(0, { duration: 200 })),
        );
        fingerX.value = withSequence(
          withTiming(-sign * 20, { duration: 0 }),
          withTiming(sign * distance, { duration: 700, easing: Easing.out(Easing.cubic) }),
          withDelay(400, withTiming(-sign * 20, { duration: 0 })),
        );
        fingerScale.value = withSequence(
          withTiming(1, { duration: 0 }),
          withTiming(0.85, { duration: 200, easing: Easing.out(Easing.quad) }),
          withDelay(700, withTiming(1, { duration: 0 })),
        );
        cardX.value = withSequence(
          withTiming(0, { duration: 200 }),
          withTiming(sign * distance, { duration: 600, easing: Easing.out(Easing.cubic) }),
          withDelay(300, withTiming(0, { duration: 350, easing: Easing.inOut(Easing.cubic) })),
        );
      };

      loop();
      const interval = setInterval(loop, 2200);
      return () => {
        clearInterval(interval);
        cancelAnimation(cardX);
        cancelAnimation(fingerX);
        cancelAnimation(fingerOpacity);
        cancelAnimation(fingerScale);
      };
    }

    if (kind === 'tap') {
      const loop = () => {
        fingerOpacity.value = withSequence(
          withTiming(1, { duration: 220 }),
          withDelay(700, withTiming(0, { duration: 200 })),
        );
        fingerScale.value = withSequence(
          withTiming(1, { duration: 0 }),
          withTiming(0.78, { duration: 220, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 220, easing: Easing.in(Easing.quad) }),
        );
      };

      loop();
      const interval = setInterval(loop, 1600);
      return () => {
        clearInterval(interval);
        cancelAnimation(fingerOpacity);
        cancelAnimation(fingerScale);
      };
    }

    if (kind === 'pull-down') {
      const loop = () => {
        fingerOpacity.value = withSequence(
          withTiming(1, { duration: 220 }),
          withDelay(1100, withTiming(0, { duration: 200 })),
        );
        fingerY.value = withSequence(
          withTiming(-12, { duration: 0 }),
          withTiming(36, { duration: 700, easing: Easing.out(Easing.cubic) }),
          withDelay(300, withTiming(-12, { duration: 350 })),
        );
        cardX.value = withSequence(
          withTiming(0, { duration: 0 }),
          withTiming(0, { duration: 1500 }), // no-op, keeps sequencing
        );
      };

      loop();
      const interval = setInterval(loop, 2000);
      return () => {
        clearInterval(interval);
        cancelAnimation(fingerOpacity);
        cancelAnimation(fingerY);
      };
    }

    return undefined;
  }, [kind, cardX, fingerX, fingerY, fingerOpacity, fingerScale]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: cardX.value }],
  }));
  const fingerStyle = useAnimatedStyle(() => ({
    opacity: fingerOpacity.value,
    transform: [
      { translateX: fingerX.value },
      { translateY: fingerY.value },
      { scale: fingerScale.value },
    ],
  }));

  // Right-swipe demo: shows green "Start" reveal under sliding card.
  // Left-swipe demo: shows amber "Reopen" reveal.
  // Tap & pull-down: simpler demos.
  const showRevealRight = kind === 'swipe-right';
  const showRevealLeft = kind === 'swipe-left';

  return (
    <View style={demoStyles.frame}>
      {showRevealRight && (
        <View style={[demoStyles.reveal, demoStyles.revealLeft, { backgroundColor: '#D1FAE5' }]}>
          <Ionicons name="play" size={18} color="#10B981" />
          <Text style={[demoStyles.revealText, { color: '#10B981' }]}>Start</Text>
        </View>
      )}
      {showRevealLeft && (
        <View style={[demoStyles.reveal, demoStyles.revealRight, { backgroundColor: '#FEF3C7' }]}>
          <Ionicons name="arrow-undo" size={18} color="#F59E0B" />
          <Text style={[demoStyles.revealText, { color: '#F59E0B' }]}>Reopen</Text>
        </View>
      )}

      {/* Job-card mock */}
      <Animated.View style={[demoStyles.card, cardStyle]}>
        <View style={[demoStyles.cardDot, { backgroundColor: accent }]} />
        <View style={{ flex: 1 }}>
          <View style={demoStyles.cardLineLg} />
          <View style={demoStyles.cardLineSm} />
        </View>
      </Animated.View>

      {/* Floating finger */}
      <Animated.View style={[demoStyles.finger, fingerStyle]} pointerEvents="none">
        <View style={demoStyles.fingerHalo} />
        <Ionicons name="finger-print" size={28} color="#fff" />
      </Animated.View>
    </View>
  );
};

const demoStyles = StyleSheet.create({
  frame: {
    height: 96,
    borderRadius: 16,
    backgroundColor: 'rgba(99,102,241,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(99,102,241,0.14)',
    overflow: 'hidden',
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginBottom: 18,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  cardDot: {
    width: 8,
    height: 30,
    borderRadius: 4,
  },
  cardLineLg: {
    width: 120,
    height: 9,
    borderRadius: 4,
    backgroundColor: 'rgba(15,23,42,0.55)',
    marginBottom: 6,
  },
  cardLineSm: {
    width: 76,
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(15,23,42,0.25)',
  },
  reveal: {
    position: 'absolute',
    top: 14,
    bottom: 14,
    width: 90,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  revealLeft: {
    left: 14,
  },
  revealRight: {
    right: 14,
  },
  revealText: {
    fontSize: 13,
    fontWeight: '800',
  },
  finger: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    top: 28,
    alignSelf: 'center',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15,23,42,0.85)',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fingerHalo: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
});

// ─── Main Onboarding Component ─────────────
export default function Onboarding({ screenKey, tips, onComplete }: OnboardingProps) {
  const { theme, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    (async () => {
      const seen = await AsyncStorage.getItem(storageKey(screenKey));
      if (!seen) setVisible(true);
    })();
  }, [screenKey]);

  const finish = useCallback(async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    await AsyncStorage.setItem(storageKey(screenKey), '1');
    setVisible(false);
    setStep(0);
    onComplete?.();
  }, [screenKey, onComplete]);

  const next = () => {
    if (step < tips.length - 1) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setStep(step + 1);
    } else {
      finish();
    }
  };

  const back = () => {
    if (step > 0) {
      Haptics.selectionAsync().catch(() => {});
      setStep(step - 1);
    }
  };

  const skip = () => {
    Haptics.selectionAsync().catch(() => {});
    finish();
  };

  if (!visible || tips.length === 0) return null;

  const tip = tips[step];
  const isLast = step === tips.length - 1;
  const accent = tip.accent || (isDark ? theme.brand.primary : UI.brand.primary);
  const arrow = tip.arrowDirection || 'none';
  const position = tip.position || 'center';

  // Position the card on screen
  const justifyContent =
    position === 'top' ? 'flex-start' :
    position === 'bottom' ? 'flex-end' :
    'center';

  const paddingTop = position === 'top' ? insets.top + 70 : 0;
  const paddingBottom = position === 'bottom' ? insets.bottom + 80 : 0;

  return (
    <Modal transparent animationType="fade" visible={visible} statusBarTranslucent>
      <View style={[s.backdrop, { justifyContent, paddingTop, paddingBottom }]}>
        {/* A light scrim, and deliberately not a blur.
            A frosted backdrop looks good in isolation and defeats the entire
            purpose of a tour: the arrows point at the screen behind, and that
            screen was blurred out of legibility, so the one thing a tip is
            trying to show you was the one thing you could not see. Dim enough
            to lift the card forward, clear enough to read what it is about. */}
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? 'rgba(0,0,0,0.42)' : 'rgba(15,23,42,0.22)' },
          ]}
        />
        {/* Big floating arrow above card */}
        {arrow === 'up' && <BigArrow direction="up" accent={accent} align={tip.arrowAlign} />}

        {/* Tip Card */}
        <Animated.View
          key={step}
          entering={position === 'bottom' ? FadeInUp.duration(180) : FadeInDown.duration(180)}
          exiting={FadeOut.duration(100)}
          style={[s.card, isDark && { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}
        >
          {/* Step counter pill */}
          <View style={s.headerRow}>
            <View style={[s.stepPill, { backgroundColor: accent + '18' }]}>
              <Text style={[s.stepPillText, { color: accent }]}>Step {step + 1} of {tips.length}</Text>
            </View>
            {!isLast && (
              <TouchableOpacity onPress={skip} hitSlop={20} style={s.skipBtn}>
                <Text style={[s.skipText, isDark && { color: theme.text.muted }]}>Skip</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Big icon — gentle pop on each step for a touch of delight */}
          <Animated.View
            key={`icon-${step}`}
            entering={ZoomIn.duration(220).delay(40)}
            style={[s.iconRing, { backgroundColor: accent + '18' }]}
          >
            <Ionicons name={tip.icon} size={36} color={accent} />
          </Animated.View>

          {/* Title */}
          <Text style={[s.title, isDark && { color: theme.text.title }]}>{tip.title}</Text>
          <Text style={[s.desc, isDark && { color: theme.text.body }]}>{tip.description}</Text>

          {tip.hint ? (
            <View style={[s.hintBox, { borderColor: accent + '30', backgroundColor: accent + '10' }]}>
              <Ionicons name="bulb-outline" size={18} color={accent} style={{ marginTop: 1 }} />
              <Text style={[s.hintText, isDark && { color: theme.text.body }]}>{tip.hint}</Text>
            </View>
          ) : null}

          {/* Demo (animated swipe / tap / pull) */}
          {tip.demo && <GestureDemo kind={tip.demo} accent={accent} />}

          {/* Footer: progress bar + buttons */}
          <View style={s.footer}>
            {/* Progress bar — clearer "how much is left" than dots */}
            {tips.length > 1 && (
              <View style={[s.progressTrack, isDark && { backgroundColor: theme.surface.border }]}>
                <Animated.View
                  style={[
                    s.progressFill,
                    {
                      backgroundColor: accent,
                      width: `${((step + 1) / tips.length) * 100}%`,
                    },
                  ]}
                />
              </View>
            )}

            <View style={s.btnRow}>
              {step > 0 && (
                <TouchableOpacity
                  onPress={back}
                  style={[s.backBtn, isDark && { borderColor: theme.surface.border }]}
                  activeOpacity={0.75}
                  hitSlop={8}
                >
                  <Ionicons name="arrow-back" size={20} color={isDark ? theme.text.muted : UI.text.muted} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={next}
                style={[s.cta, { backgroundColor: accent }]}
                activeOpacity={0.85}
              >
                <Text style={s.ctaText}>{isLast ? "Let's go" : 'Next'}</Text>
                <Ionicons
                  name={isLast ? 'checkmark-circle' : 'arrow-forward'}
                  size={20}
                  color="#fff"
                  style={{ marginLeft: 8 }}
                />
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>

        {/* Big floating arrow below card */}
        {arrow === 'down' && <BigArrow direction="down" accent={accent} align={tip.arrowAlign} />}
      </View>
    </Modal>
  );
}

// ─── Styles ────────────────────────────────
const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#fff',
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 22,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  stepPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  skipBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  skipText: {
    fontSize: 15,
    fontWeight: '600',
    color: UI.text.muted,
  },
  iconRing: {
    width: 64,
    height: 64,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: UI.text.title,
    marginBottom: 10,
    letterSpacing: -0.4,
    lineHeight: 32,
  },
  desc: {
    fontSize: 17,
    color: UI.text.body,
    lineHeight: 25,
    marginBottom: 14,
    fontWeight: '500',
  },
  hintBox: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  hintText: {
    flex: 1,
    fontSize: 14,
    color: UI.text.body,
    lineHeight: 20,
    fontWeight: '500',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  progressTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: UI.surface.divider,
    marginRight: 14,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderRadius: 14,
    minWidth: 130,
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#fff',
  },
});
