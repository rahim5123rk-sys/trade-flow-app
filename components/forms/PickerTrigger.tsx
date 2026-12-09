import {Ionicons} from '@expo/vector-icons';
import React from 'react';
import {Platform, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

/**
 * The field you tap to pick a saved record.
 *
 * Styled as an input rather than a button, because that is what it stands in
 * for — the alternative to typing the details yourself. Lifted out of
 * CustomerSelector so the property section opens its saved addresses through
 * the same control, instead of the small outlined pill it used to have.
 */
interface Props {
  label: string;
  /** The chosen record's name, or empty for the placeholder. */
  value?: string;
  placeholder: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}

export function PickerTrigger({label, value, placeholder, icon = 'search', onPress}: Props) {
  const {theme, isDark} = useAppTheme();

  return (
    <>
      <Text style={[styles.label, isDark && {color: theme.text.muted}]}>{label}</Text>
      <TouchableOpacity
        style={[
          styles.btn,
          isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border},
        ]}
        activeOpacity={0.7}
        onPress={onPress}
      >
        <View style={styles.left}>
          <View style={styles.iconWrap}>
            <Ionicons name={icon} size={18} color={UI.brand.primary} />
          </View>
          <Text
            style={
              value
                ? [styles.text, isDark && {color: theme.text.title}]
                : [styles.placeholder, isDark && {color: theme.text.muted}]
            }
            numberOfLines={1}
          >
            {value || placeholder}
          </Text>
        </View>
        <Ionicons
          name="chevron-down"
          size={18}
          color={isDark ? theme.text.muted : UI.text.muted}
        />
      </TouchableOpacity>
    </>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: UI.text.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  btn: {
    backgroundColor: Platform.OS === 'ios' ? 'rgba(248,250,252,0.8)' : UI.surface.base,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  left: {flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1},
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(99,102,241,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: {fontSize: 16, color: UI.text.title, fontWeight: '600', flex: 1},
  placeholder: {fontSize: 16, color: UI.text.muted, flex: 1},
});
