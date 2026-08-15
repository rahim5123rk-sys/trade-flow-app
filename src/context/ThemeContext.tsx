// ============================================
// FILE: src/context/ThemeContext.tsx
// App-wide dark mode context with AsyncStorage persistence
// ============================================

import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {createContext, useContext, useEffect, useState} from 'react';
import {useColorScheme, ViewStyle} from 'react-native';
import {Colors, DarkColors, DarkUI, UI} from '../../constants/theme';

const STORAGE_KEY = '@gaspilot_dark_mode';
const LEGACY_STORAGE_KEY = '@pilotlight_dark_mode';

/** Resolved theme actually applied to the UI. */
type ThemeMode = 'light' | 'dark';
/** User's saved choice. 'system' follows the device's light/dark setting. */
type ThemePreference = 'system' | 'light' | 'dark';

/** Gradient tuple type compatible with expo-linear-gradient */
type GradientPair = readonly [string, string, ...string[]];

/** Structural type matching both UI and DarkUI */
export interface ThemeTokens {
  brand: {primary: string; primaryDark: string; secondary: string; accent: string; success: string; warning: string; danger: string};
  status: {inProgress: string; pending: string; complete: string; paid: string};
  gradients: Record<string, GradientPair>;
  glass: {bg: string; border: string};
  text: {title: string; body: string; bodyLight: string; secondary: string; muted: string; placeholder: string; white: string; inverse: string};
  surface: {base: string; card: string; elevated: string; primaryLight: string; divider: string; border: string; muted: string};
  shadow: ViewStyle;
  shadowLight: ViewStyle;
}

interface ColorsCompat {
  primary: string; primaryDark: string; secondary: string; background: string;
  card: string; text: string; textLight: string; border: string;
  success: string; warning: string; danger: string;
  light: Record<string, string>; dark: Record<string, string>;
  shadow: ViewStyle;
}

interface ThemeContextValue {
  /** Resolved theme currently applied ('light' | 'dark'). */
  mode: ThemeMode;
  /** User's saved choice ('system' | 'light' | 'dark'). */
  preference: ThemePreference;
  isDark: boolean;
  /** Toggles between explicit light/dark (leaves 'system'). */
  toggleTheme: () => void;
  /** Back-compat: sets an explicit light/dark choice. */
  setMode: (mode: ThemeMode) => void;
  /** Sets the saved preference, including 'system'. */
  setPreference: (preference: ThemePreference) => void;
  theme: ThemeTokens;
  colors: ColorsCompat;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  preference: 'system',
  isDark: false,
  toggleTheme: () => { },
  setMode: () => { },
  setPreference: () => { },
  theme: UI as ThemeTokens,
  colors: Colors as ColorsCompat,
});

export function ThemeProvider({children}: {children: React.ReactNode}) {
  // Default to 'system' so the launch (native splash) and the app agree.
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  // Device light/dark, updates live when the user changes it in iOS/Android.
  const deviceScheme = useColorScheme();

  // Load persisted preference on mount. Existing users who explicitly chose
  // light/dark keep it; everyone else (no stored value) gets 'system'.
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        const legacyStored = stored ? null : await AsyncStorage.getItem(LEGACY_STORAGE_KEY);
        const resolved = stored || legacyStored;
        if (resolved === 'dark' || resolved === 'light' || resolved === 'system') {
          setPreferenceState(resolved);
          if (!stored && legacyStored) {
            await AsyncStorage.setItem(STORAGE_KEY, legacyStored);
            await AsyncStorage.removeItem(LEGACY_STORAGE_KEY);
          }
        }
      } catch {
        // Fallback to 'system'
      }
    })();
  }, []);

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => { });
  };

  const setMode = (newMode: ThemeMode) => setPreference(newMode);

  const isDark = preference === 'system' ? deviceScheme === 'dark' : preference === 'dark';
  const mode: ThemeMode = isDark ? 'dark' : 'light';

  const toggleTheme = () => {
    // An explicit toggle opts out of 'system' and picks the opposite of current.
    setPreference(isDark ? 'light' : 'dark');
  };

  const theme = isDark ? DarkUI : UI;
  const colors = isDark ? DarkColors : Colors;

  return (
    <ThemeContext.Provider value={{mode, preference, isDark, toggleTheme, setMode, setPreference, theme, colors}}>
      {children}
    </ThemeContext.Provider>
  );
}

/** Access current theme – use this everywhere instead of importing UI / Colors directly */
export function useAppTheme() {
  return useContext(ThemeContext);
}
