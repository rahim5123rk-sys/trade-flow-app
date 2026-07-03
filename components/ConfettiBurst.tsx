// ──────────────────────────────────────────────────────────────
// ConfettiBurst — a subtle, one-shot confetti celebration.
//
// Renders nothing until `trigger` changes to a new truthy value,
// then plays a brief burst of small pieces that float up, drift,
// spin and fade. Purely decorative: pointerEvents="none" so it
// never blocks touches. Self-unmounts when the animation ends.
// ──────────────────────────────────────────────────────────────

import React, {useEffect, useState} from 'react';
import {Dimensions, StyleSheet, View} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const {width, height} = Dimensions.get('window');

// Brand-aligned, restrained palette (blue accent, success green,
// warm amber, white). No purple.
const PIECE_COLORS = ['#2563EB', '#16A34A', '#F59E0B', '#FFFFFF'];
const PIECE_COUNT = 14;

type PieceProps = {index: number; onDone?: () => void};

function Piece({index, onDone}: PieceProps) {
  const progress = useSharedValue(0);

  // Emit from just above the bottom, spread around the centre.
  const startX = width / 2 + (Math.random() * 200 - 100);
  const startY = height - 120 - Math.random() * 20;
  const drift = Math.random() * 140 - 70;
  const rise = 130 + Math.random() * 90;
  const spin = Math.random() * 320 - 160;
  const size = 6 + Math.random() * 5;
  const color = PIECE_COLORS[index % PIECE_COLORS.length];

  useEffect(() => {
    progress.value = withTiming(
      1,
      {duration: 950 + Math.random() * 450, easing: Easing.out(Easing.cubic)},
      (finished) => {
        // Only the last piece signals completion.
        if (finished && index === PIECE_COUNT - 1 && onDone) runOnJS(onDone)();
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    transform: [
      {translateX: drift * progress.value},
      {translateY: -rise * progress.value},
      {rotate: `${spin * progress.value}deg`},
    ],
    // Hold briefly, then fade out over the back half.
    opacity: 1 - Math.max(0, progress.value - 0.4) / 0.6,
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: startX,
          top: startY,
          width: size,
          height: size * 1.6,
          borderRadius: 1.5,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

export default function ConfettiBurst({trigger}: {trigger: number}) {
  const [playId, setPlayId] = useState(0);

  useEffect(() => {
    if (trigger > 0) setPlayId(trigger);
  }, [trigger]);

  if (playId === 0) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* key restarts the whole burst each time trigger changes */}
      <View key={playId} style={StyleSheet.absoluteFill} pointerEvents="none">
        {Array.from({length: PIECE_COUNT}).map((_, i) => (
          <Piece key={i} index={i} onDone={() => setPlayId(0)} />
        ))}
      </View>
    </View>
  );
}
