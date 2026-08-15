// ──────────────────────────────────────────────────────────────
// AppButton — the one button. Three strict tiers:
//   primary   → solid blue fill, white text (one per screen)
//   secondary → light-grey fill, dark text (theme-aware)
//   tertiary  → text only, no fill / border
//
// Presses scale to 0.97 with spring. Primary fires a light impact
// haptic. Loading keeps a fixed width and shows label + spinner
// ("Sending…") — never collapses to a spinner alone.
// ──────────────────────────────────────────────────────────────

import {Ionicons} from '@expo/vector-icons';
import React from 'react';
import {ActivityIndicator, StyleSheet, Text, TextStyle, View, ViewStyle} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {useAnimatedStyle, useSharedValue, withSpring} from 'react-native-reanimated';
import {DS, secondaryColors} from '../../constants/designSystem';
import {useAppTheme} from '../../src/context/ThemeContext';
import {hapticLight} from './haptics';

type Tier = 'primary' | 'secondary' | 'tertiary';

interface Props {
  label: string;
  onPress: () => void;
  tier?: Tier;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
  haptic?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  fullWidth?: boolean;
}

export default function AppButton({
  label,
  onPress,
  tier = 'primary',
  icon,
  loading = false,
  loadingLabel,
  disabled = false,
  haptic,
  style,
  textStyle,
  fullWidth,
}: Props) {
  const {isDark} = useAppTheme();
  const scale = useSharedValue(1);
  const isDisabled = disabled || loading;

  const useHaptic = haptic ?? tier === 'primary';

  // Press gesture: scale down, haptic + fire on release, scale back.
  const gesture = Gesture.Tap()
    .enabled(!isDisabled)
    .onBegin(() => {
      scale.value = withSpring(0.97, {damping: 15, stiffness: 300});
    })
    .onFinalize(() => {
      scale.value = withSpring(1, {damping: 15, stiffness: 300});
    })
    .onEnd(() => {
      if (useHaptic) hapticLight();
      onPress();
    });

  const animStyle = useAnimatedStyle(() => ({transform: [{scale: scale.value}]}));

  const {bg, text} = resolveColors(tier, isDark);
  const spinnerColor = tier === 'primary' ? DS.accentText : text;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[
          styles.base,
          tier !== 'tertiary' && {backgroundColor: bg},
          fullWidth && {alignSelf: 'stretch'},
          isDisabled && {opacity: 0.55},
          animStyle,
          style,
        ]}
      >
        {loading ? (
          <>
            <Text style={[styles.label, {color: text}, textStyle]}>{loadingLabel ?? label}</Text>
            <ActivityIndicator size="small" color={spinnerColor} style={{marginLeft: 8}} />
          </>
        ) : (
          <>
            {icon ? <Ionicons name={icon} size={18} color={text} style={{marginRight: 8}} /> : null}
            <Text style={[styles.label, {color: text}, textStyle]}>{label}</Text>
          </>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

function resolveColors(tier: Tier, isDark: boolean): {bg: string; text: string} {
  if (tier === 'primary') return {bg: DS.accent, text: DS.accentText};
  if (tier === 'secondary') return secondaryColors(isDark);
  return {bg: 'transparent', text: DS.accent};
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: DS.radius,
  },
  label: {fontSize: 16, fontWeight: '700'},
});
