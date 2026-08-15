// ──────────────────────────────────────────────────────────────
// StatusPill — the one pill used for every status, everywhere.
//
//   selected (default)  → solid status fill, white text
//   unselected          → light-grey fill, grey text
//   muted               → light-grey fill, grey text (info, not a
//                         status — e.g. a reference badge)
//
// Identical radius / padding / font size at every call site.
// Fill animates over 150ms when selection changes.
// ──────────────────────────────────────────────────────────────

import React from 'react';
import {Pressable, StyleSheet, Text, TextStyle, ViewStyle} from 'react-native';
import Animated, {interpolateColor, useAnimatedStyle, useDerivedValue, withTiming} from 'react-native-reanimated';
import {DS, StatusKind, statusFill, statusKind} from '../../constants/designSystem';
import {useAppTheme} from '../../src/context/ThemeContext';
import {hapticSelection} from './haptics';

const AnimatedText = Animated.createAnimatedComponent(Text);

interface Props {
  label: string;
  /** Explicit kind, or pass `status` to resolve from a free-text label. */
  kind?: StatusKind;
  status?: string;
  selected?: boolean;
  muted?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export default function StatusPill({label, kind, status, selected = true, muted = false, onPress, style, textStyle}: Props) {
  const {isDark} = useAppTheme();
  const resolvedKind: StatusKind = kind ?? (status ? statusKind(status) : 'info');
  const fill = statusFill(resolvedKind);
  const unselectedBg = isDark ? '#2C2C2E' : DS.secondaryFillLight;
  const unselectedText = isDark ? '#AEAEB2' : DS.textSecondary;

  const on = muted ? 0 : selected ? 1 : 0;
  const progress = useDerivedValue(() => withTiming(on, {duration: 150}), [on]);

  const bgStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [unselectedBg, fill]),
  }));
  const textColorStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [unselectedText, '#FFFFFF']),
  }));

  const handlePress = onPress
    ? () => {
        hapticSelection();
        onPress();
      }
    : undefined;

  return (
    <Pressable onPress={handlePress} disabled={!onPress}>
      <Animated.View style={[styles.pill, bgStyle, style]}>
        <AnimatedText style={[styles.text, textColorStyle, textStyle]}>{label}</AnimatedText>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: DS.radiusPill,
    alignSelf: 'flex-start',
  },
  text: {fontSize: 12, fontWeight: '700'},
});
