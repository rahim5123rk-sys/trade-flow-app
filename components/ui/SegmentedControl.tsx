// ──────────────────────────────────────────────────────────────
// SegmentedControl — one shared control for tab-style rows.
// Grey track, white selected pill, dark text. Identical height /
// radius / selected-pill style at every call site. Counts go in
// the label, e.g. "Active (11)".
// ──────────────────────────────────────────────────────────────

import React from 'react';
import {LayoutChangeEvent, Pressable, StyleSheet, Text, View, ViewStyle} from 'react-native';
import Animated, {useAnimatedStyle, useSharedValue, withSpring} from 'react-native-reanimated';
import {DS} from '../../constants/designSystem';
import {useAppTheme} from '../../src/context/ThemeContext';
import {hapticSelection} from './haptics';

export interface Segment {
  key: string;
  label: string;
}

interface Props {
  segments: Segment[];
  value: string;
  onChange: (key: string) => void;
  style?: ViewStyle;
}

export default function SegmentedControl({segments, value, onChange, style}: Props) {
  const {isDark} = useAppTheme();
  const [width, setWidth] = React.useState(0);
  const idx = Math.max(0, segments.findIndex((s) => s.key === value));
  const n = segments.length;
  const seg = n > 0 ? width / n : 0;
  const x = useSharedValue(0);

  React.useEffect(() => {
    x.value = withSpring(idx * seg, {damping: 18, stiffness: 220});
  }, [idx, seg, x]);

  const thumbStyle = useAnimatedStyle(() => ({transform: [{translateX: x.value}]}));

  const trackBg = isDark ? '#1C1C1E' : DS.secondaryFillLight;
  const thumbBg = isDark ? '#3A3A3C' : '#FFFFFF';

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  return (
    <View style={[styles.track, {backgroundColor: trackBg}, style]} onLayout={onLayout}>
      {seg > 0 && (
        <Animated.View
          style={[styles.thumb, {width: seg - 4, backgroundColor: thumbBg}, thumbStyle]}
        />
      )}
      {segments.map((s) => {
        const active = s.key === value;
        return (
          <Pressable
            key={s.key}
            style={styles.segment}
            onPress={() => {
              if (!active) {
                hapticSelection();
                onChange(s.key);
              }
            }}
          >
            <Text
              style={[
                styles.label,
                {color: active ? DS.textPrimary : isDark ? '#C7C7CC' : '#475569'},
                active && {fontWeight: '700'},
              ]}
              numberOfLines={1}
            >
              {s.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    height: 40,
    borderRadius: DS.radius,
    padding: 2,
    position: 'relative',
  },
  thumb: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 2,
    borderRadius: DS.radius - 2,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  segment: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  label: {fontSize: 14, fontWeight: '600'},
});
