import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

/**
 * The heading above a section of a form.
 *
 * It exists because every form wrote its own, and they had drifted apart: the
 * CP12 had a gradient icon and "Landlord Details"; the service record had a
 * green icon and "SiteAddress / Tenant"; and the five single-appliance forms
 * shared a step that put plain text above the customer section and **no
 * heading at all** above the property one — so on those forms the tenant and
 * address fields appeared under nothing, with no indication whose address was
 * being asked for.
 *
 * One component so a section cannot be unlabelled, and so the labels cannot
 * disagree with each other again.
 */
export type FormSectionTone = 'customer' | 'property';

interface Props {
  title: string;
  /** Picks the icon and its colour; keeps the two sections distinguishable. */
  tone: FormSectionTone;
  /** Extra space above, for a section that follows another. */
  spaced?: boolean;
}

export function FormSectionHeader({title, tone, spaced}: Props) {
  const {theme, isDark} = useAppTheme();

  const gradient = tone === 'property'
    ? (UI.gradients.successLight as [string, string])
    : (isDark
      ? [theme.brand.primary, theme.brand.primaryDark] as [string, string]
      : UI.gradients.primary as [string, string]);

  return (
    <View style={[styles.header, spaced && {marginTop: 24}]}>
      <LinearGradient colors={gradient} style={styles.icon}>
        <Ionicons
          name={tone === 'property' ? 'home' : 'person'}
          size={16}
          // On the dark theme brand.primary is white, so a white glyph on it
          // would vanish — the same trap the toggles fell into.
          color={tone === 'customer' && isDark ? theme.text.inverse : UI.text.white}
        />
      </LinearGradient>
      <Text style={[styles.title, {color: theme.text.title}]}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12},
  icon: {width: 32, height: 32, borderRadius: 10, justifyContent: 'center', alignItems: 'center'},
  title: {fontSize: 17, fontWeight: '700'},
});
