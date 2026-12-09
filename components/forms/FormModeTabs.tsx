import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

/**
 * New / Existing tabs, for any part of a form that can take a saved record.
 *
 * Lifted out of CustomerSelector so the property section can use the same
 * control. Those two sections sit one above the other on every gas form and
 * asked the same question — new one, or one you already have — in two
 * different ways: the customer had these tabs, and the property had a small
 * outlined "Choose from existing" pill. Same question, two controls, two
 * places to learn.
 */
export interface FormModeTab<T extends string> {
  key: T;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}

interface Props<T extends string> {
  tabs: FormModeTab<T>[];
  value: T;
  onChange: (key: T) => void;
}

export function FormModeTabs<T extends string>({tabs, value, onChange}: Props<T>) {
  const {theme, isDark} = useAppTheme();

  return (
    <Animated.View
      entering={FadeInDown.delay(50).duration(350)}
      style={[styles.tabBar, isDark && {backgroundColor: theme.surface.elevated}]}
    >
      {tabs.map((tab) => {
        const active = value === tab.key;
        return (
          <TouchableOpacity
            key={tab.key}
            activeOpacity={0.7}
            style={styles.tab}
            onPress={() => onChange(tab.key)}
          >
            {active ? (
              <LinearGradient
                colors={isDark
                  ? [theme.brand.primary, theme.brand.primaryDark] as [string, string]
                  : UI.gradients.primary as [string, string]}
                start={{x: 0, y: 0}}
                end={{x: 1, y: 1}}
                style={styles.tabGradient}
              >
                <Ionicons
                  name={tab.icon}
                  size={16}
                  color={isDark ? theme.text.inverse : UI.text.white}
                />
                <Text style={[styles.tabTextActive, isDark && {color: theme.text.inverse}]}>
                  {tab.label}
                </Text>
              </LinearGradient>
            ) : (
              <View style={styles.tabInner}>
                <Ionicons
                  name={tab.icon}
                  size={16}
                  color={isDark ? theme.text.muted : UI.text.muted}
                />
                <Text style={[styles.tabText, isDark && {color: theme.text.muted}]}>
                  {tab.label}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(241,245,249,0.8)',
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
    gap: 4,
  },
  tab: {flex: 1, borderRadius: 12, overflow: 'hidden'},
  tabGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  tabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
  },
  tabText: {fontWeight: '600', color: UI.text.muted, fontSize: 14},
  tabTextActive: {fontWeight: '700', color: UI.text.white, fontSize: 14},
});
