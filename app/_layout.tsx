import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import React, { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/context/AuthContext';
import { OfflineProvider } from '../src/context/OfflineContext';
import { SubscriptionProvider } from '../src/context/SubscriptionContext';
import { ThemeProvider } from '../src/context/ThemeContext';

SplashScreen.preventAutoHideAsync();

// Lives inside the providers so it can read auth state. Keeping the native
// splash visible until auth resolves means we don't need a second in-app
// loading/logo screen — the splash hands straight off to the destination.
// Done here (not in `index`) so it also works for deep links that skip `index`.
function AppNavigator() {
  const { isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading) {
      SplashScreen.hideAsync();
    }
  }, [isLoading]);

  return (
    <Stack screenOptions={{ headerShown: false, gestureEnabled: false }}>
      {/* Entry point (redirect logic) */}
      <Stack.Screen name="index" />

      {/* Login/Register screens */}
      <Stack.Screen name="(auth)" />

      {/* ✅ THE NEW UNIFIED APP (This was missing) */}
      <Stack.Screen name="(app)" />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    'ClashDisplay-Semibold': require('../assets/fonts/ClashDisplay-Semibold.otf'),
  });

  // While fonts load, render nothing — the native splash stays on screen.
  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <SubscriptionProvider>
            <OfflineProvider>
              <AppNavigator />
            </OfflineProvider>
            </SubscriptionProvider>
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}