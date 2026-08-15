import {Ionicons} from '@expo/vector-icons';
import {router} from 'expo-router';
import React from 'react';
import {Linking, Platform, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

interface HeroJob {
  id: string;
  status: string;
  scheduled_date: number;
  customer_snapshot?: {
    name?: string;
    address?: string;
    phone?: string;
  };
}

interface Props {
  todayTotal: number;
  todayDone: number;
  nextJob: HeroJob | null;
  delay?: number;
}

const formatTimeUntil = (target: number): string => {
  const diffMs = target - Date.now();
  if (diffMs < 0) return 'Now';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins ? `${hours}h ${remMins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'tomorrow' : `${days}d`;
};

const formatTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});

const isSameDay = (a: number, b: number): boolean => {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
};

export default function TodayStatusHero({todayTotal, todayDone, nextJob, delay = 0}: Props) {
  const {theme, isDark} = useAppTheme();
  const phone = nextJob?.customer_snapshot?.phone ?? '';
  const address = nextJob?.customer_snapshot?.address ?? '';
  const customerName = nextJob?.customer_snapshot?.name ?? '';
  const isNextToday = nextJob ? isSameDay(nextJob.scheduled_date, Date.now()) : false;

  const progressPct = todayTotal > 0 ? Math.round((todayDone / todayTotal) * 100) : 0;

  const callCustomer = () => {
    if (!phone) return;
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const openDirections = () => {
    if (!address) return;
    const encoded = encodeURIComponent(address);
    const url = Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${encoded}`
      : `https://www.google.com/maps/dir/?api=1&destination=${encoded}`;
    Linking.openURL(url);
  };

  const openNextJob = () => {
    if (!nextJob) return;
    router.push({pathname: '/(app)/jobs/[id]', params: {id: nextJob.id, from: 'jobs'}} as any);
  };

  // No upcoming jobs at all → simple "all clear" state.
  if (!nextJob && todayTotal === 0) {
    return (
      <Animated.View entering={FadeInDown.delay(delay).springify()} style={[s.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
        <View style={s.row}>
          <View style={[s.iconCircle, {backgroundColor: UI.status.complete + '18'}]}>
            <Ionicons name="checkmark-circle" size={20} color={UI.status.complete} />
          </View>
          <View style={{flex: 1}}>
            <Text style={[s.heroTitle, {color: theme.text.title}]}>All clear</Text>
            <Text style={[s.heroSub, {color: theme.text.muted}]}>No jobs scheduled today</Text>
          </View>
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeInDown.delay(delay).springify()} style={[s.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
      {/* Today progress strip */}
      {todayTotal > 0 && (
        <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/(app)/jobs' as any)} style={s.progressRow}>
          <View style={{flex: 1}}>
            <Text style={[s.progressLabel, {color: theme.text.muted}]}>TODAY</Text>
            <Text style={[s.progressValue, {color: theme.text.title}]}>
              {todayDone} of {todayTotal} done
            </Text>
          </View>
          <View style={[s.progressBarTrack, {backgroundColor: isDark ? theme.surface.elevated : '#EEF2F6'}]}>
            <View style={[s.progressBarFill, {width: `${progressPct}%`, backgroundColor: theme.brand.primary}]} />
          </View>
        </TouchableOpacity>
      )}

      {/* Next job inline action row */}
      {nextJob && (
        <>
          {todayTotal > 0 && <View style={[s.divider, {backgroundColor: isDark ? theme.surface.divider : '#EEF2F6'}]} />}
          <TouchableOpacity activeOpacity={0.85} onPress={openNextJob} style={s.nextRow}>
            <View style={[s.iconCircle, {backgroundColor: theme.brand.primary + '18'}]}>
              <Ionicons name="navigate" size={18} color={theme.brand.primary} />
            </View>
            <View style={{flex: 1, minWidth: 0}}>
              <Text style={[s.nextLabel, {color: theme.text.muted}]}>
                NEXT · {isNextToday ? `in ${formatTimeUntil(nextJob.scheduled_date)}` : `${formatTime(nextJob.scheduled_date)}`}
              </Text>
              <Text style={[s.nextTitle, {color: theme.text.title}]} numberOfLines={1}>
                {customerName || 'Next job'}
              </Text>
            </View>
            <View style={s.actionsRow}>
              {phone ? (
                <TouchableOpacity
                  onPress={(e) => {e.stopPropagation?.(); callCustomer();}}
                  style={[s.iconBtn, {backgroundColor: UI.status.complete + '18'}]}
                  activeOpacity={0.7}
                  hitSlop={8}
                >
                  <Ionicons name="call" size={18} color={UI.status.complete} />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={(e) => {e.stopPropagation?.(); openDirections();}}
                style={[s.iconBtn, {backgroundColor: theme.brand.primary + '18'}]}
                activeOpacity={0.7}
                hitSlop={8}
                disabled={!address}
              >
                <Ionicons name="navigate" size={18} color={theme.brand.primary} />
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </>
      )}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.12)',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  row: {flexDirection: 'row', alignItems: 'center', gap: 12},
  progressRow: {flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 4},
  progressLabel: {fontSize: 11, fontWeight: '700', letterSpacing: 0.6, marginBottom: 2},
  progressValue: {fontSize: 16, fontWeight: '700', letterSpacing: -0.2},
  progressBarTrack: {flex: 1.4, height: 6, borderRadius: 3, overflow: 'hidden'},
  progressBarFill: {height: '100%', borderRadius: 3},
  divider: {height: 1, marginVertical: 12},
  nextRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
  iconCircle: {width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center'},
  nextLabel: {fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: 2},
  nextTitle: {fontSize: 15, fontWeight: '700', letterSpacing: -0.1},
  heroTitle: {fontSize: 16, fontWeight: '800'},
  heroSub: {fontSize: 13, marginTop: 2},
  actionsRow: {flexDirection: 'row', gap: 8},
  iconBtn: {width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center'},
});
