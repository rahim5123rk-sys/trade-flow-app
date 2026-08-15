import {Ionicons} from '@expo/vector-icons';
import {router} from 'expo-router';
import React, {useState} from 'react';
import {Linking, Platform, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import MapView, {Marker, PROVIDER_DEFAULT} from 'react-native-maps';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

// NOTE: This component is intentionally kept in the repo but not rendered
// (see dashboard.tsx). The original implementation used expo-location to
// estimate drive time and bias geocoding to the user's area. That code path
// is removed so the app no longer carries an unused location-permission
// surface - Apple App Review flags NSLocationWhenInUseUsageDescription on
// binaries that never actually request location. If maps are reintroduced,
// restore the location-aware logic from git history.

interface NextJob {
  id: string;
  title: string;
  scheduled_date: number;
  customer_snapshot?: {
    name?: string;
    address?: string;
    address_line_1?: string;
    city?: string;
    postal_code?: string;
    phone?: string;
  };
}

interface Coords {
  latitude: number;
  longitude: number;
}

const formatTimeUntil = (target: number): string => {
  const diffMs = target - Date.now();
  if (diffMs < 0) return 'Now';
  const mins = Math.round(diffMs / 60000);
  if (mins < 60) return `in ${mins} min`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins ? `in ${hours}h ${remMins}m` : `in ${hours}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
};

const formatTime = (ts: number): string =>
  new Date(ts).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});

export default function NextJobCard({job, delay = 0}: {job: NextJob; delay?: number}) {
  const {theme, isDark} = useAppTheme();
  // Map/drive-time was driven by expo-location geocoding; removed to avoid
  // shipping an unused location permission. Values stay null so the map
  // section below collapses out of the layout. See file-header note.
  const [destCoords] = useState<Coords | null>(null);
  const [userCoords] = useState<Coords | null>(null);
  const [driveTimeMin] = useState<number | null>(null);
  const [distanceMi] = useState<number | null>(null);

  const snapshot = job.customer_snapshot;
  const address = snapshot?.address ?? '';
  const phone = snapshot?.phone ?? '';
  const customerName = snapshot?.name ?? 'Customer';

  // The string handed to Apple/Google Maps deep link - keep their own bias to user location.
  const directionsQuery = address || [snapshot?.address_line_1, snapshot?.city, snapshot?.postal_code].filter(Boolean).join(', ');

  const openDirections = () => {
    if (!directionsQuery) return;
    const encoded = encodeURIComponent(directionsQuery);
    const url = Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${encoded}`
      : `https://www.google.com/maps/dir/?api=1&destination=${encoded}`;
    Linking.openURL(url);
  };

  const callCustomer = () => {
    if (!phone) return;
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const region = destCoords
    ? {
      latitude: destCoords.latitude,
      longitude: destCoords.longitude,
      latitudeDelta: 0.02,
      longitudeDelta: 0.02,
    }
    : null;

  return (
    <Animated.View entering={FadeInDown.delay(delay).springify()} style={[s.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={() => router.push({pathname: '/(app)/jobs/[id]', params: {id: job.id, from: 'jobs'}} as any)}
      >
        <View style={s.header}>
          <View style={{flex: 1}}>
            <Text style={[s.label, {color: theme.text.muted}]}>NEXT JOB · {formatTimeUntil(job.scheduled_date)}</Text>
            <Text style={[s.title, {color: theme.text.title}]} numberOfLines={1}>{customerName}</Text>
            <Text style={[s.address, {color: theme.text.body}]} numberOfLines={2}>{address || 'No address on file'}</Text>
          </View>
          <View style={[s.timePill, {backgroundColor: theme.brand.primary + '14'}]}>
            <Text style={[s.timePillText, {color: theme.brand.primary}]}>{formatTime(job.scheduled_date)}</Text>
          </View>
        </View>

        {region && (
          <View style={s.mapWrap}>
            <MapView
              style={s.map}
              provider={PROVIDER_DEFAULT}
              initialRegion={region}
              pointerEvents="none"
              showsUserLocation={!!userCoords}
              showsMyLocationButton={false}
              showsCompass={false}
              toolbarEnabled={false}
            >
              <Marker coordinate={destCoords!} pinColor={theme.brand.primary} />
            </MapView>
            {(driveTimeMin !== null && distanceMi !== null) && (
              <View style={[s.driveBadge, {backgroundColor: isDark ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.95)'}]}>
                <Ionicons name="car-outline" size={14} color={theme.text.title} />
                <Text style={[s.driveBadgeText, {color: theme.text.title}]}>
                  ~{driveTimeMin} min · {distanceMi.toFixed(1)} mi
                </Text>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>

      <View style={s.actions}>
        {phone ? (
          <TouchableOpacity style={[s.actionBtn, {backgroundColor: UI.status.complete + '18'}]} onPress={callCustomer} activeOpacity={0.7}>
            <Ionicons name="call" size={18} color={UI.status.complete} />
            <Text style={[s.actionText, {color: UI.status.complete}]}>Call</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[s.actionBtn, {backgroundColor: theme.brand.primary + '18', flex: 1}]}
          onPress={openDirections}
          activeOpacity={0.7}
          disabled={!address}
        >
          <Ionicons name="navigate" size={18} color={theme.brand.primary} />
          <Text style={[s.actionText, {color: theme.brand.primary}]}>Directions</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.12)',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  header: {flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12},
  label: {fontSize: 11, fontWeight: '700', letterSpacing: 0.5, marginBottom: 4},
  title: {fontSize: 18, fontWeight: '800', marginBottom: 2, letterSpacing: -0.2},
  address: {fontSize: 13, lineHeight: 18},
  timePill: {borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6},
  timePillText: {fontSize: 13, fontWeight: '700'},
  mapWrap: {height: 140, borderRadius: 14, overflow: 'hidden', marginBottom: 12, position: 'relative'},
  map: {...StyleSheet.absoluteFillObject},
  driveBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  driveBadgeText: {fontSize: 12, fontWeight: '700'},
  actions: {flexDirection: 'row', gap: 8},
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  actionText: {fontSize: 14, fontWeight: '700'},
});
