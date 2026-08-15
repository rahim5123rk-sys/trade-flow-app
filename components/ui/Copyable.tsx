// ──────────────────────────────────────────────────────────────
// Copyable — tap-to-copy for reference numbers, phone numbers and
// bank details. Copies to the clipboard, fires a light haptic and
// shows a self-contained "Copied" toast for ~1.5s.
// ──────────────────────────────────────────────────────────────

import * as Clipboard from 'expo-clipboard';
import React from 'react';
import {Pressable, StyleSheet, Text, View, ViewStyle} from 'react-native';
import Animated, {FadeIn, FadeOut} from 'react-native-reanimated';
import {DS} from '../../constants/designSystem';
import {hapticLight} from './haptics';

interface Props {
  /** Value placed on the clipboard. */
  value: string;
  children: React.ReactNode;
  toastLabel?: string;
  style?: ViewStyle;
}

export default function Copyable({value, children, toastLabel = 'Copied', style}: Props) {
  const [shown, setShown] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onPress = async () => {
    try {
      await Clipboard.setStringAsync(value);
    } catch {
      /* clipboard unavailable — still show feedback */
    }
    hapticLight();
    setShown(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), 1500);
  };

  return (
    <View style={[styles.wrap, style]}>
      <Pressable onPress={onPress} hitSlop={6}>
        {children}
      </Pressable>
      {shown && (
        <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(200)} style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toastLabel}</Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {position: 'relative', alignSelf: 'flex-start'},
  toast: {
    position: 'absolute',
    bottom: '100%',
    alignSelf: 'center',
    marginBottom: 6,
    backgroundColor: DS.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  toastText: {color: '#FFFFFF', fontSize: 11, fontWeight: '700'},
});
