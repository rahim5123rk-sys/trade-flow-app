// ============================================
// FILE: components/DateField.tsx
// A tappable date field backed by the native date picker.
//
// Issue Date and Due Date on invoices and quotes were free-text inputs, so
// the format was whatever got typed and a typo became the date on a customer's
// invoice. Four fields across two screens use this.
// ============================================

import {Ionicons} from '@expo/vector-icons';
import DateTimePicker, {DateTimePickerEvent} from '@react-native-community/datetimepicker';
import React, {useCallback, useState} from 'react';
import {
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {dateForPicker, formatHumanDate} from '../src/utils/humanDate';

interface DateFieldProps {
  label: string;
  /** Stored display string, e.g. "1 August 2026". */
  value: string;
  onChange: (humanDate: string) => void;
  /** Shown when empty. */
  placeholder?: string;
  /** Allows the field to be emptied again. */
  clearable?: boolean;
  /** Opens this many days ahead when empty — a due date is rarely today. */
  defaultDaysAhead?: number;
  isDark: boolean;
  theme: any;
}

export function DateField({
  label,
  value,
  onChange,
  placeholder = 'Select a date',
  clearable = false,
  defaultDaysAhead = 0,
  isDark,
  theme,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  // Held locally so the spinner can be scrolled without rewriting the field on
  // every tick; the value is committed on Done.
  const [draft, setDraft] = useState<Date>(() => dateForPicker(value, defaultDaysAhead));

  const openPicker = useCallback(() => {
    setDraft(dateForPicker(value, defaultDaysAhead));
    setOpen(true);
  }, [value, defaultDaysAhead]);

  const handleChange = useCallback((event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') {
      // Android's dialog is modal and commits on its own, so there is no Done
      // button to wait for.
      setOpen(false);
      if (event.type === 'set' && selected) onChange(formatHumanDate(selected));
      return;
    }
    if (selected) setDraft(selected);
  }, [onChange]);

  const confirm = useCallback(() => {
    setOpen(false);
    onChange(formatHumanDate(draft));
  }, [draft, onChange]);

  const borderColor = isDark ? theme.surface.border : '#E2E8F0';
  const fieldBg = isDark ? theme.surface.elevated : '#FFFFFF';
  const hasValue = !!value?.trim();

  return (
    <View>
      <Text style={[styles.label, {color: isDark ? theme.text.muted : '#64748B'}]}>
        {label}
      </Text>

      <TouchableOpacity
        style={[styles.field, {backgroundColor: fieldBg, borderColor}]}
        activeOpacity={0.7}
        onPress={openPicker}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${hasValue ? value : 'not set'}. Tap to choose a date.`}
      >
        <Text
          style={[
            styles.fieldText,
            {color: hasValue
              ? (isDark ? theme.text.title : '#0F172A')
              : (isDark ? theme.text.placeholder : '#94A3B8')},
          ]}
          numberOfLines={1}
        >
          {hasValue ? value : placeholder}
        </Text>
        <Ionicons
          name="calendar-outline"
          size={17}
          color={isDark ? theme.text.muted : '#94A3B8'}
        />
      </TouchableOpacity>

      {open && Platform.OS === 'android' && (
        <DateTimePicker
          value={draft}
          mode="date"
          display="default"
          onChange={handleChange}
        />
      )}

      {Platform.OS === 'ios' && (
        <Modal transparent visible={open} animationType="fade">
          <View style={styles.overlay}>
            <View style={[styles.sheet, {backgroundColor: isDark ? theme.surface.card : '#FFFFFF'}]}>
              <Text style={[styles.sheetTitle, {color: isDark ? theme.text.title : '#0F172A'}]}>
                {label}
              </Text>

              <DateTimePicker
                value={draft}
                mode="date"
                display="spinner"
                onChange={handleChange}
                textColor={isDark ? '#FFFFFF' : '#000000'}
                themeVariant={isDark ? 'dark' : 'light'}
              />

              <TouchableOpacity
                style={[styles.confirmBtn, {backgroundColor: theme.brand.primary}]}
                onPress={confirm}
              >
                <Text style={[styles.confirmText, {color: theme.text.inverse}]}>Done</Text>
              </TouchableOpacity>

              <View style={styles.sheetFooter}>
                {clearable && hasValue ? (
                  <TouchableOpacity
                    onPress={() => {setOpen(false); onChange('');}}
                    accessibilityLabel={`Clear ${label}`}
                  >
                    <Text style={[styles.footerAction, {color: theme.brand.danger}]}>Clear</Text>
                  </TouchableOpacity>
                ) : <View />}
                <TouchableOpacity onPress={() => setOpen(false)}>
                  <Text style={[styles.footerAction, {color: isDark ? theme.text.muted : '#64748B'}]}>
                    Cancel
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {fontSize: 12, fontWeight: '700', marginBottom: 6, letterSpacing: 0.2},
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  fieldText: {flex: 1, fontSize: 15, fontWeight: '600'},
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {borderRadius: 20, padding: 20, width: '100%', alignItems: 'center'},
  sheetTitle: {fontSize: 16, fontWeight: '800', marginBottom: 4},
  confirmBtn: {
    marginTop: 12,
    paddingVertical: 13,
    borderRadius: 12,
    width: '100%',
    alignItems: 'center',
  },
  confirmText: {fontSize: 15, fontWeight: '700'},
  sheetFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginTop: 14,
  },
  footerAction: {fontSize: 14, fontWeight: '600'},
});

export default DateField;
