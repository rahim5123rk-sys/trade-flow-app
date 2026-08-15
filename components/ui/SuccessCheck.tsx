// SuccessCheck — a 400ms animated checkmark shown at success
// moments (invoice saved, cert issued, email sent) before the
// screen/modal dismisses. Fires a success haptic on appear.

import {Ionicons} from '@expo/vector-icons';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import Animated, {Easing, runOnJS, useAnimatedStyle, useSharedValue, withSequence, withTiming} from 'react-native-reanimated';
import {DS} from '../../constants/designSystem';
import {hapticSuccess} from './haptics';

interface Props {
  visible: boolean;
  onDone?: () => void;
  size?: number;
}

export default function SuccessCheck({visible, onDone, size = 72}: Props) {
  const scale = useSharedValue(0);
  const opacity = useSharedValue(0);

  React.useEffect(() => {
    if (!visible) return;
    hapticSuccess();
    opacity.value = withTiming(1, {duration: 120});
    scale.value = withSequence(
      withTiming(1.1, {duration: 260, easing: Easing.out(Easing.back(2))}),
      withTiming(1, {duration: 140}, (finished) => {
        if (finished && onDone) runOnJS(onDone)();
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const anim = useAnimatedStyle(() => ({opacity: opacity.value, transform: [{scale: scale.value}]}));

  if (!visible) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={styles.center}>
        <Animated.View style={[styles.badge, {width: size, height: size, borderRadius: size / 2}, anim]}>
          <Ionicons name="checkmark" size={size * 0.55} color="#FFFFFF" />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  badge: {backgroundColor: DS.success, alignItems: 'center', justifyContent: 'center'},
});
