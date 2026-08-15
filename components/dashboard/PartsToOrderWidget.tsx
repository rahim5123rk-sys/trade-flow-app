import {Ionicons} from '@expo/vector-icons';
import {router} from 'expo-router';
import React from 'react';
import {ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Animated, {FadeInDown, FadeInRight} from 'react-native-reanimated';
import {useAppTheme} from '../../src/context/ThemeContext';
import {usePartsToOrder, type PartToOrder} from '../../hooks/usePartsToOrder';

const PartCard = ({part, onMarkOrdered, delay}: {part: PartToOrder; onMarkOrdered: () => void; delay: number}) => {
  const {theme, isDark} = useAppTheme();
  return (
    <Animated.View entering={FadeInRight.delay(delay).springify()}>
      <TouchableOpacity
        style={[s.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
        activeOpacity={0.78}
        onPress={() => router.push({pathname: '/(app)/jobs/[id]', params: {id: part.job_id, from: 'dashboard'}} as any)}
      >
        <View style={s.topRow}>
          <View style={[s.iconWrap, {backgroundColor: isDark ? theme.surface.elevated : '#FFF7ED'}]}>
            <Ionicons name="cube-outline" size={16} color="#D97706" />
          </View>
          <View style={[s.qtyPill, {backgroundColor: isDark ? theme.surface.elevated : '#F3F4F6'}]}>
            <Text style={[s.qtyText, {color: theme.text.body}]}>×{part.quantity}</Text>
          </View>
        </View>

        <Text style={[s.name, {color: theme.text.title}]} numberOfLines={2}>{part.name}</Text>
        <Text style={[s.meta, {color: theme.text.muted}]} numberOfLines={1}>{part.job_address}</Text>

        <TouchableOpacity
          style={[s.markBtn, {backgroundColor: theme.brand.primary + '14'}]}
          onPress={(e) => {
            e.stopPropagation?.();
            onMarkOrdered();
          }}
          activeOpacity={0.7}
        >
          <Ionicons name="checkmark-circle-outline" size={14} color={theme.brand.primary} />
          <Text style={[s.markText, {color: theme.brand.primary}]}>Mark ordered</Text>
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
};

export default function PartsToOrderWidget({delay = 0}: {delay?: number}) {
  const {theme, isDark} = useAppTheme();
  const {parts, markOrdered} = usePartsToOrder();

  if (parts.length === 0) return null;

  return (
    <Animated.View entering={FadeInDown.delay(delay).springify()} style={{marginBottom: 4}}>
      <View style={s.headerRow}>
        <Text style={[s.sectionLabel, {color: theme.text.title}]}>Parts to Order</Text>
        <View style={[s.countBadge, isDark && {backgroundColor: theme.surface.elevated}]}>
          <Text style={[s.countText, {color: theme.brand.primary}]}>{parts.length}</Text>
        </View>
      </View>
      <Text style={[s.hint, {color: theme.text.muted}]}>For jobs in the next 7 days</Text>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {parts.map((p, i) => (
          <PartCard key={p.id} part={p} onMarkOrdered={() => markOrdered(p.id)} delay={i * 50} />
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  headerRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, marginTop: 8},
  sectionLabel: {fontSize: 18, fontWeight: '700', letterSpacing: -0.2},
  hint: {fontSize: 13, fontWeight: '500', marginBottom: 14},
  countBadge: {backgroundColor: '#EBF2FF', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12},
  countText: {fontSize: 13, fontWeight: '700'},
  row: {paddingRight: 8, gap: 12, marginBottom: 24},
  card: {
    width: 220,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.12)',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  topRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12},
  iconWrap: {width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  qtyPill: {paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999},
  qtyText: {fontSize: 12, fontWeight: '700'},
  name: {fontSize: 15, fontWeight: '700', marginBottom: 4, lineHeight: 20},
  meta: {fontSize: 12, marginBottom: 12},
  markBtn: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderRadius: 10},
  markText: {fontSize: 12, fontWeight: '700'},
});
