import {Ionicons} from '@expo/vector-icons';
import {Tabs} from 'expo-router';
import React from 'react';
import {Platform, Pressable, StyleSheet, View} from 'react-native';
import {useAppTheme} from '../../../src/context/ThemeContext';
import {useGlobalFab} from '../_layout';

// NOTE: LiquidGlassTabBar (components/LiquidGlassNav.tsx) is intentionally kept
// in the repo as a backup. The user prefers a flat, solid bottom bar over the
// glass/floating look, so we use the default React Navigation tab bar here.
// The centre "+" tab is a placeholder route that does not navigate - its
// custom tabBarButton opens the global FAB quick-actions menu instead.

const TAB_ICONS: Record<string, {active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap}> = {
  dashboard: {active: 'grid', inactive: 'grid-outline'},
  calendar: {active: 'calendar', inactive: 'calendar-outline'},
  documents: {active: 'document-text', inactive: 'document-text-outline'},
  jobs: {active: 'briefcase', inactive: 'briefcase-outline'},
};

const TAB_TITLES: Record<string, string> = {
  dashboard: 'Home',
  calendar: 'Calendar',
  documents: 'Docs',
  jobs: 'Jobs',
};

function PlusTabButton({onPress}: {onPress: () => void}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={plusStyles.touchable}
      accessibilityRole="button"
      accessibilityLabel="Create new"
    >
      <View style={plusStyles.circle}>
        <Ionicons name="add" size={22} color="#FFFFFF" />
      </View>
    </Pressable>
  );
}

const plusStyles = StyleSheet.create({
  touchable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default function TabsLayout() {
  const {theme, isDark} = useAppTheme();
  const {toggleFab} = useGlobalFab();

  return (
    <Tabs
      screenOptions={({route}) => ({
        headerShown: false,
        tabBarActiveTintColor: theme.brand.primary,
        tabBarInactiveTintColor: theme.text.muted,
        tabBarStyle: {
          backgroundColor: isDark ? theme.surface.elevated : '#FFFFFF',
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.surface.divider,
          // Flat against the bottom: no shadow, no blur, no floating margin.
          elevation: 0,
          shadowOpacity: 0,
          height: Platform.OS === 'ios' ? 84 : 64,
          paddingTop: 6,
        },
        tabBarLabelStyle: {fontSize: 11, fontWeight: '600', marginTop: 2},
        tabBarIcon: ({focused, color, size}) => {
          const icons = TAB_ICONS[route.name];
          if (!icons) return null;
          return (
            <Ionicons
              name={focused ? icons.active : icons.inactive}
              size={size}
              color={color}
            />
          );
        },
        title: TAB_TITLES[route.name] ?? route.name,
      })}
    >
      <Tabs.Screen name="dashboard" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen
        name="create"
        options={{
          title: '',
          tabBarButton: () => <PlusTabButton onPress={toggleFab} />,
        }}
        listeners={{
          tabPress: (e) => {
            // Prevent default navigation - this tab only exists to host the
            // centre "+" button. Tapping it should open the FAB menu, not
            // route to the placeholder screen.
            e.preventDefault();
            toggleFab();
          },
        }}
      />
      <Tabs.Screen name="documents" />
      <Tabs.Screen
        name="jobs"
        listeners={({navigation}) => ({
          // Tapping the Jobs tab always returns to the list view, even if the
          // user had drilled into a specific job (e.g. from the dashboard's
          // missed-jobs bar). Without this, the tab would stay on the detail
          // screen and feel "stuck".
          tabPress: () => {
            navigation.navigate('jobs', {screen: 'index'} as never);
          },
        })}
      />
    </Tabs>
  );
}
