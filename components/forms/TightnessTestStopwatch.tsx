// TightnessTestStopwatch
//
// A small inline 2-minute stopwatch helper for gas safety forms. The
// regulatory tightness test is timed (typically 2 minutes once the rig is
// pressurised); engineers were timing it on their phone clock anyway, so
// surfacing it next to the existing "Tightness test performed" control saves
// app-switching mid-job.
//
// The stopwatch is purely a helper:
//   - It does not write anything to the form state.
//   - It does not block submission.
//   - Whether the engineer uses it is entirely optional.
//
// At 2 minutes the chip turns green and a soft haptic fires, but nothing else
// changes - the engineer still ticks the Yes/No/N/A control themselves based
// on the actual gauge reading.
//
// Starting it also starts a Live Activity, so the countdown carries on in the
// Dynamic Island and on the Lock Screen. That is the whole point of timing it
// here: both hands are on the gauge, and the phone goes in a pocket or on top
// of the boiler the moment the clock starts. The activity is a mirror, never a
// source - if Live Activities are off, or this is Android, everything below
// still works exactly as it did.

import {Ionicons} from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Platform, Pressable, StyleSheet, Text, View} from 'react-native';
import {
  completeTightnessTest,
  endTightnessTest,
  startTightnessTest,
  type RunningTest,
} from '../../modules/widget-bridge';
import {useAppTheme} from '../../src/context/ThemeContext';

const TARGET_SECONDS = 120; // Two minutes.

type State = 'idle' | 'running' | 'paused' | 'done';

function formatTime(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(clamped / 60);
  const ss = clamped % 60;
  return `${mm}:${ss.toString().padStart(2, '0')}`;
}

export function TightnessTestStopwatch({
  label = '2-minute tightness test timer',
  compact = false,
}: {
  /** Override the helper label (defaults to "2-minute tightness test timer"). */
  label?: string;
  /** Render in a tighter horizontal layout for sitting next to a chip row. */
  compact?: boolean;
}) {
  const {theme, isDark} = useAppTheme();
  const [state, setState] = useState<State>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const baseMsRef = useRef(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const targetFiredRef = useRef(false);
  // The Live Activity mirroring this timer, if one could be started.
  const activityRef = useRef<RunningTest | null>(null);

  // Nothing should outlive the screen: leaving a countdown on the Lock Screen
  // after the engineer has moved on is worse than never showing one.
  useEffect(() => () => {
    const running = activityRef.current;
    activityRef.current = null;
    if (running) void endTightnessTest(running);
  }, []);

  // Tick while running. We compute elapsed from a wall-clock anchor rather
  // than incrementing a counter, so the timer stays accurate if the JS thread
  // stalls during PDF generation or photo capture.
  useEffect(() => {
    if (state !== 'running') {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }
    intervalRef.current = setInterval(() => {
      if (startedAtRef.current == null) return;
      const ms = baseMsRef.current + (Date.now() - startedAtRef.current);
      setElapsedMs(ms);
      if (!targetFiredRef.current && ms >= TARGET_SECONDS * 1000) {
        targetFiredRef.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setState('done');
        const running = activityRef.current;
        activityRef.current = null;
        // Left on the Lock Screen for a couple of minutes: the haptic is easy
        // to miss through a jacket, and the engineer should be able to look
        // and see it finished rather than find nothing there.
        if (running) void completeTightnessTest(running);
      }
    }, 250);
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [state]);

  const start = useCallback(() => {
    const now = Date.now();
    startedAtRef.current = now;
    baseMsRef.current = elapsedMs; // resume from where we paused (0 if idle)
    targetFiredRef.current = elapsedMs >= TARGET_SECONDS * 1000;
    setState('running');
    Haptics.selectionAsync().catch(() => {});

    // Resuming carries the real remainder across, so the Island and the screen
    // never show two different clocks.
    void startTightnessTest({
      now,
      remainingMs: TARGET_SECONDS * 1000 - elapsedMs,
    }).then((running) => {
      if (running) activityRef.current = running;
    });
  }, [elapsedMs]);

  const pause = useCallback(() => {
    // A paused activity would keep counting down in the Island — ActivityKit
    // has no notion of a held timer — so it goes, and resuming starts a fresh
    // one from the remainder.
    const running = activityRef.current;
    activityRef.current = null;
    if (running) void endTightnessTest(running);

    if (startedAtRef.current != null) {
      baseMsRef.current = baseMsRef.current + (Date.now() - startedAtRef.current);
    }
    startedAtRef.current = null;
    setElapsedMs(baseMsRef.current);
    setState((s) => (s === 'done' ? 'done' : 'paused'));
  }, []);

  const reset = useCallback(() => {
    const running = activityRef.current;
    activityRef.current = null;
    if (running) void endTightnessTest(running);

    startedAtRef.current = null;
    baseMsRef.current = 0;
    targetFiredRef.current = false;
    setElapsedMs(0);
    setState('idle');
    if (Platform.OS === 'ios') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, []);

  const elapsedSec = elapsedMs / 1000;
  const isDone = state === 'done' || elapsedSec >= TARGET_SECONDS;
  const remainingSec = Math.max(0, TARGET_SECONDS - elapsedSec);
  const displayText = isDone
    ? `Done · ${formatTime(elapsedSec)}`
    : state === 'running'
      ? formatTime(remainingSec)
      : state === 'paused'
        ? `Paused · ${formatTime(elapsedSec)}`
        : '2:00';

  const accent = isDone
    ? '#10B981'
    : state === 'running'
      ? theme.brand.primary
      : isDark
        ? theme.text.muted
        : '#64748B';

  const bg = isDark ? theme.surface.elevated : '#F8FAFC';
  const border = isDark ? theme.surface.border : '#E2E8F0';

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact, {backgroundColor: bg, borderColor: border}]}>
      <View style={styles.left}>
        <Ionicons
          name={isDone ? 'checkmark-circle' : state === 'running' ? 'timer' : 'timer-outline'}
          size={18}
          color={accent}
        />
        <View style={{flex: 1}}>
          <Text style={[styles.label, {color: isDark ? theme.text.muted : '#64748B'}]} numberOfLines={1}>
            {label}
          </Text>
          <Text style={[styles.value, {color: accent}]}>{displayText}</Text>
        </View>
      </View>
      <View style={styles.actions}>
        {state === 'running' ? (
          <Pressable onPress={pause} style={({pressed}) => [styles.btn, {borderColor: accent}, pressed && styles.btnPressed]}>
            <Ionicons name="pause" size={14} color={accent} />
            <Text style={[styles.btnText, {color: accent}]}>Pause</Text>
          </Pressable>
        ) : (
          <Pressable onPress={start} style={({pressed}) => [styles.btn, {borderColor: accent}, pressed && styles.btnPressed]}>
            <Ionicons name="play" size={14} color={accent} />
            <Text style={[styles.btnText, {color: accent}]}>{state === 'paused' ? 'Resume' : 'Start'}</Text>
          </Pressable>
        )}
        {(state !== 'idle' || elapsedMs > 0) && (
          <Pressable onPress={reset} style={({pressed}) => [styles.btnGhost, pressed && styles.btnPressed]}>
            <Ionicons name="refresh" size={14} color={isDark ? theme.text.muted : '#64748B'} />
            <Text style={[styles.btnTextGhost, {color: isDark ? theme.text.muted : '#64748B'}]}>Reset</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
    marginTop: 8,
  },
  wrapCompact: {
    paddingVertical: 8,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  value: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  btnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  btnPressed: {
    opacity: 0.6,
  },
  btnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  btnTextGhost: {
    fontSize: 12,
    fontWeight: '600',
  },
});
