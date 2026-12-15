import {Ionicons} from '@expo/vector-icons';
import React, {useState} from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {UI} from '../../constants/theme';
import {useAppTheme} from '../../src/context/ThemeContext';

/**
 * A single choice, as a field rather than a row of chips.
 *
 * Chips are right for two or three short options where seeing them all at once
 * is the point. Past that they wrap into a block that takes the height of a
 * paragraph to say one word — which is what the tightness calculator's fuel
 * and pipe size rows had become at four and six options. A field shows the
 * answer, and the options only when asked for.
 */
export interface SelectOption {
  value: string;
  label: string;
  /** A second line in the list — what the option means, not what it is called. */
  note?: string;
}

interface Props {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** Rendered tight, for sitting inside a card. */
  compact?: boolean;
}

export function SelectField({
  label, value, options, onChange, placeholder = 'Choose', compact = false,
}: Props) {
  const {theme, isDark} = useAppTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find(o => o.value === value);

  return (
    <View>
      {!compact && (
        <Text style={[styles.label, {color: isDark ? theme.text.muted : '#64748B'}]}>
          {label}
        </Text>
      )}

      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        style={[
          styles.field,
          compact && styles.fieldCompact,
          isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border},
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.value,
            {color: selected ? (isDark ? theme.text.title : UI.text.title) : theme.text.muted},
          ]}
        >
          {selected?.label ?? placeholder}
        </Text>
        <Ionicons name="chevron-down" size={16} color={theme.text.muted} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* Stops a tap inside the sheet from closing it. */}
          <Pressable
            style={[
              styles.sheet,
              isDark && {backgroundColor: theme.surface.card},
            ]}
            onPress={() => {}}
          >
            <Text style={[styles.sheetTitle, {color: isDark ? theme.text.title : UI.text.title}]}>
              {label}
            </Text>

            <ScrollView bounces={false} style={styles.list}>
              {options.map(option => {
                const active = option.value === value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    activeOpacity={0.7}
                    onPress={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                    style={[
                      styles.option,
                      isDark && {borderBottomColor: theme.surface.divider},
                    ]}
                  >
                    <View style={{flex: 1}}>
                      <Text style={[
                        styles.optionLabel,
                        {color: isDark ? theme.text.title : UI.text.title},
                        active && {color: UI.brand.primary, fontWeight: '700'},
                      ]}>
                        {option.label}
                      </Text>
                      {!!option.note && (
                        <Text style={[styles.optionNote, {color: theme.text.muted}]}>
                          {option.note}
                        </Text>
                      )}
                    </View>
                    {active && (
                      <Ionicons name="checkmark" size={19} color={UI.brand.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase',
    letterSpacing: 0.4, marginBottom: 6,
  },
  field: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#fff', borderWidth: 1, borderColor: UI.surface.divider,
    borderRadius: 11, paddingHorizontal: 13, paddingVertical: 12, gap: 8,
  },
  fieldCompact: {paddingVertical: 9, paddingHorizontal: 11},
  value: {fontSize: 15, fontWeight: '600', flex: 1},

  backdrop: {
    flex: 1, backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    paddingTop: 18, paddingBottom: 34, paddingHorizontal: 18,
    maxHeight: '70%',
  },
  sheetTitle: {
    fontSize: 12, fontWeight: '800', textTransform: 'uppercase',
    letterSpacing: 0.6, marginBottom: 10, textAlign: 'center',
  },
  list: {flexGrow: 0},
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UI.surface.divider,
  },
  optionLabel: {fontSize: 15.5, fontWeight: '600'},
  optionNote: {fontSize: 12.5, marginTop: 2},
});
