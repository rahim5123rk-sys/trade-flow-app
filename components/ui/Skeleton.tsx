// Skeleton shimmer placeholder for list/loading states — replaces
// full-screen spinners. Composes into rows via <SkeletonRow/>.

import React from 'react';
import {StyleSheet, View, ViewStyle} from 'react-native';
import Animated, {Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming} from 'react-native-reanimated';
import {DS} from '../../constants/designSystem';
import {useAppTheme} from '../../src/context/ThemeContext';

export function Skeleton({width, height = 12, radius = 6, style}: {width?: number | string; height?: number; radius?: number; style?: ViewStyle}) {
  const {isDark} = useAppTheme();
  const opacity = useSharedValue(0.5);
  React.useEffect(() => {
    opacity.value = withRepeat(withTiming(1, {duration: 750, easing: Easing.inOut(Easing.ease)}), -1, true);
  }, [opacity]);
  const anim = useAnimatedStyle(() => ({opacity: opacity.value}));
  return (
    <Animated.View
      style={[
        {width: (width as any) ?? '100%', height, borderRadius: radius, backgroundColor: isDark ? '#2C2C2E' : '#E5E7EB'},
        anim,
        style,
      ]}
    />
  );
}

/** A generic card-shaped skeleton row for document/job lists. */
export function SkeletonRow() {
  const {isDark} = useAppTheme();
  return (
    <View style={[styles.row, {backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF', borderColor: isDark ? '#2C2C2E' : DS.border}]}>
      <Skeleton width={40} height={40} radius={12} />
      <View style={{flex: 1, gap: 8}}>
        <Skeleton width={'70%'} height={13} />
        <Skeleton width={'45%'} height={11} />
      </View>
      <Skeleton width={56} height={22} radius={999} />
    </View>
  );
}

export function SkeletonList({count = 6}: {count?: number}) {
  return (
    <View style={{gap: 12}}>
      {Array.from({length: count}).map((_, i) => (
        <SkeletonRow key={i} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: DS.radiusCard,
    borderWidth: 1,
  },
});
