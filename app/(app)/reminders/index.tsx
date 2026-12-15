// ============================================
// FILE: app/(app)/reminders/index.tsx
// Personal reminders with local notifications, grouped the way Apple's
// Reminders app groups them (overdue / today / upcoming / no date).
// ============================================

import {Ionicons} from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import {router, useFocusEffect} from 'expo-router';
import React, {useCallback, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SectionList,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {GlassIconButton} from '../../../components/GlassIconButton';
import {UI} from '../../../constants/theme';
import {
  bucketFor,
  Reminder,
  ReminderBucket,
  useReminders,
} from '../../../hooks/useReminders';
import {useAppTheme} from '../../../src/context/ThemeContext';
import type {ReminderRepeatRule} from '../../../src/services/notifications';
import {switchColors} from '../../../src/utils/switchColors';

const REPEAT_OPTIONS: {value: ReminderRepeatRule; label: string}[] = [
  {value: 'none', label: 'Never'},
  {value: 'daily', label: 'Daily'},
  {value: 'weekly', label: 'Weekly'},
  {value: 'monthly', label: 'Monthly'},
  {value: 'yearly', label: 'Yearly'},
];

const BUCKET_TITLES: Record<ReminderBucket, string> = {
  overdue: 'Overdue',
  today: 'Today',
  upcoming: 'Upcoming',
  someday: 'No date',
};

const BUCKET_ORDER: ReminderBucket[] = ['overdue', 'today', 'upcoming', 'someday'];

function formatDue(dueAt: string | null): string {
  if (!dueAt) return '';
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return '';

  const today = new Date();
  const isToday = due.toDateString() === today.toDateString();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = due.toDateString() === tomorrow.toDateString();

  const time = due.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  if (isToday) return `Today at ${time}`;
  if (isTomorrow) return `Tomorrow at ${time}`;
  return `${due.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'})} at ${time}`;
}

/** Next whole hour — a saner default than "right now", which fires instantly. */
function defaultDueDate(): Date {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d;
}

export default function RemindersScreen() {
  const insets = useSafeAreaInsets();
  const {theme, isDark} = useAppTheme();
  const {
    reminders,
    loading,
    error,
    refresh,
    createReminder,
    updateReminder,
    toggleComplete,
    deleteReminder,
  } = useReminders();

  const [showCompleted, setShowCompleted] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [hasDueDate, setHasDueDate] = useState(true);
  const [dueDate, setDueDate] = useState<Date>(defaultDueDate);
  const [repeatRule, setRepeatRule] = useState<ReminderRepeatRule>('none');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  // Synchronous guard: state updates are async, so two taps in the same tick
  // would both pass a `saving` check and create duplicate reminders.
  const savingRef = useRef(false);

  useFocusEffect(useCallback(() => {refresh();}, [refresh]));

  const sections = useMemo(() => {
    const open = reminders.filter((r) => !r.completed_at);
    const done = reminders.filter((r) => r.completed_at);

    const grouped: Record<ReminderBucket, Reminder[]> = {
      overdue: [], today: [], upcoming: [], someday: [],
    };
    for (const reminder of open) grouped[bucketFor(reminder)].push(reminder);

    const result = BUCKET_ORDER
      .filter((bucket) => grouped[bucket].length > 0)
      .map((bucket) => ({title: BUCKET_TITLES[bucket], bucket, data: grouped[bucket]}));

    if (showCompleted && done.length > 0) {
      result.push({title: 'Completed', bucket: 'someday' as ReminderBucket, data: done});
    }
    return result;
  }, [reminders, showCompleted]);

  const completedCount = useMemo(
    () => reminders.filter((r) => r.completed_at).length,
    [reminders],
  );

  const openNew = () => {
    setEditing(null);
    setTitle('');
    setNotes('');
    setHasDueDate(true);
    setDueDate(defaultDueDate());
    setRepeatRule('none');
    setModalVisible(true);
  };

  const openEdit = (reminder: Reminder) => {
    setEditing(reminder);
    setTitle(reminder.title);
    setNotes(reminder.notes ?? '');
    setHasDueDate(!!reminder.due_at);
    setDueDate(reminder.due_at ? new Date(reminder.due_at) : defaultDueDate());
    setRepeatRule(reminder.repeat_rule);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!title.trim()) return;
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const draft = {
        title,
        notes,
        dueAt: hasDueDate ? dueDate : null,
        // A repeat without a due date has nothing to repeat from.
        repeatRule: hasDueDate ? repeatRule : ('none' as ReminderRepeatRule),
      };
      if (editing) {
        await updateReminder(editing.id, draft);
      } else {
        await createReminder(draft);
      }
      setModalVisible(false);
    } catch (e: any) {
      Alert.alert('Could not save', e?.message || 'Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleLongPress = (reminder: Reminder) => {
    Alert.alert(reminder.title, undefined, [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Edit', onPress: () => openEdit(reminder)},
      {
        text: reminder.completed_at ? 'Mark as not done' : 'Mark as done',
        onPress: () => {void toggleComplete(reminder.id);},
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteReminder(reminder.id).catch((e) =>
            Alert.alert('Could not delete', e?.message || 'Please try again.'),
          );
        },
      },
    ]);
  };

  const renderReminder = ({item, index}: {item: Reminder; index: number}) => {
    const done = !!item.completed_at;
    const overdue = !done && bucketFor(item) === 'overdue';

    return (
      <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 8)).springify()}>
        <TouchableOpacity
          onPress={() => openEdit(item)}
          onLongPress={() => handleLongPress(item)}
          activeOpacity={0.7}
          style={[s.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
        >
          <TouchableOpacity
            onPress={() => {void toggleComplete(item.id);}}
            hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
            accessibilityRole="checkbox"
            accessibilityState={{checked: done}}
            accessibilityLabel={done ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`}
            style={s.checkWrap}
          >
            <Ionicons
              name={done ? 'checkmark-circle' : 'ellipse-outline'}
              size={24}
              color={done ? theme.brand.success : (isDark ? theme.text.muted : UI.text.muted)}
            />
          </TouchableOpacity>

          <View style={{flex: 1}}>
            <Text
              style={[
                s.cardTitle,
                {color: theme.text.title},
                done && {textDecorationLine: 'line-through', color: theme.text.muted},
              ]}
              numberOfLines={2}
            >
              {item.title}
            </Text>

            {!!item.notes && (
              <Text style={[s.cardNotes, {color: theme.text.muted}]} numberOfLines={2}>
                {item.notes}
              </Text>
            )}

            {(!!item.due_at || item.repeat_rule !== 'none') && (
              <View style={s.metaRow}>
                {!!item.due_at && (
                  <>
                    <Ionicons
                      name="alarm-outline"
                      size={12}
                      color={overdue ? theme.brand.danger : theme.text.muted}
                    />
                    <Text
                      style={[
                        s.metaText,
                        {color: overdue ? theme.brand.danger : theme.text.muted},
                      ]}
                    >
                      {formatDue(item.due_at)}
                    </Text>
                  </>
                )}
                {item.repeat_rule !== 'none' && (
                  <>
                    <Ionicons name="repeat" size={12} color={theme.text.muted} style={{marginLeft: 8}} />
                    <Text style={[s.metaText, {color: theme.text.muted}]}>
                      {REPEAT_OPTIONS.find((o) => o.value === item.repeat_rule)?.label}
                    </Text>
                  </>
                )}
              </View>
            )}
          </View>
        </TouchableOpacity>
      </Animated.View>
    );
  };

  return (
    <View style={[s.container, {paddingTop: insets.top, backgroundColor: theme.surface.base}]}>
      {/* Header */}
      <View style={s.header}>
        <GlassIconButton onPress={() => router.back()} />
        <Text style={[s.screenTitle, {color: theme.text.title}]}>Reminders</Text>
        <View style={{width: 36}} />
      </View>

      {completedCount > 0 && (
        <TouchableOpacity
          style={s.showCompletedBtn}
          onPress={() => setShowCompleted((v) => !v)}
          activeOpacity={0.7}
        >
          <Text style={[s.showCompletedText, {color: theme.brand.primary}]}>
            {showCompleted ? 'Hide' : 'Show'} completed ({completedCount})
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <ActivityIndicator style={{marginTop: 40}} color={theme.brand.primary} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={renderReminder}
          renderSectionHeader={({section}) => (
            <Text style={[s.sectionHeader, {color: theme.text.muted, backgroundColor: theme.surface.base}]}>
              {section.title}
            </Text>
          )}
          contentContainerStyle={[s.list, {paddingBottom: insets.bottom + 120}]}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            error ? (
              <Text style={[s.errorText, {color: theme.brand.danger}]}>{error}</Text>
            ) : null
          }
          ListEmptyComponent={
            <View style={s.emptyWrap}>
              <Ionicons name="alarm-outline" size={48} color={isDark ? theme.text.muted : UI.text.muted} />
              <Text style={[s.emptyText, {color: theme.text.muted}]}>No reminders yet</Text>
              <Text style={[s.emptySubtext, {color: theme.text.muted}]}>
                Tap + to add one and we&apos;ll notify you when it&apos;s due
              </Text>
            </View>
          }
        />
      )}

      {/* FAB */}
      <TouchableOpacity
        onPress={openNew}
        activeOpacity={0.85}
        style={[s.fab, {bottom: insets.bottom + 100, zIndex: 20, elevation: 12}]}
        accessibilityLabel="Add reminder"
      >
        <Ionicons name="add" size={28} color="#fff" />
      </TouchableOpacity>

      {/* Editor */}
      <Modal visible={modalVisible} animationType="slide" transparent>
        <KeyboardAvoidingView
          style={s.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View
            style={[
              s.modalCard,
              isDark && {backgroundColor: theme.surface.card},
              {paddingBottom: insets.bottom + 16},
            ]}
          >
            <View style={s.modalHeader}>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Text style={[s.modalCancel, {color: theme.text.muted}]}>Cancel</Text>
              </TouchableOpacity>
              <Text style={[s.modalTitle, {color: theme.text.title}]}>
                {editing ? 'Edit Reminder' : 'New Reminder'}
              </Text>
              <TouchableOpacity onPress={handleSave} disabled={!title.trim() || saving}>
                <Text
                  style={[
                    s.modalSave,
                    {color: theme.brand.primary},
                    (!title.trim() || saving) && {opacity: 0.4},
                  ]}
                >
                  {saving ? 'Saving…' : 'Save'}
                </Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={[s.titleInput, {color: theme.text.title}]}
              placeholder="Reminder"
              placeholderTextColor={isDark ? theme.text.placeholder : UI.text.muted}
              autoFocus
              value={title}
              onChangeText={setTitle}
              returnKeyType="next"
            />

            <TextInput
              style={[s.notesInput, {color: theme.text.title}]}
              placeholder="Notes (optional)"
              placeholderTextColor={isDark ? theme.text.placeholder : UI.text.muted}
              multiline
              value={notes}
              onChangeText={setNotes}
              textAlignVertical="top"
            />

            <View style={[s.settingRow, {borderTopColor: theme.surface.divider}]}>
              <View style={s.settingLabelWrap}>
                <Ionicons name="alarm-outline" size={18} color={theme.brand.primary} />
                <Text style={[s.settingLabel, {color: theme.text.title}]}>Remind me</Text>
              </View>
              <Switch
                value={hasDueDate}
                onValueChange={setHasDueDate}
                {...switchColors(isDark)}
              />
            </View>

            {hasDueDate && (
              <>
                <View style={s.dateRow}>
                  <TouchableOpacity
                    style={[s.dateBtn, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}
                    onPress={() => setShowDatePicker((v) => !v)}
                  >
                    <Ionicons name="calendar-outline" size={16} color={theme.brand.primary} />
                    <Text style={[s.dateText, {color: theme.text.title}]}>
                      {dueDate.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'})}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[s.dateBtn, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}
                    onPress={() => setShowTimePicker((v) => !v)}
                  >
                    <Ionicons name="time-outline" size={16} color={theme.brand.primary} />
                    <Text style={[s.dateText, {color: theme.text.title}]}>
                      {dueDate.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'})}
                    </Text>
                  </TouchableOpacity>
                </View>

                {showDatePicker && (
                  <DateTimePicker
                    value={dueDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    themeVariant={isDark ? 'dark' : 'light'}
                    textColor={theme.text.title}
                    onChange={(_e, selected) => {
                      if (Platform.OS !== 'ios') setShowDatePicker(false);
                      if (!selected) return;
                      // Keep the chosen time, change only the day.
                      const next = new Date(dueDate);
                      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
                      setDueDate(next);
                    }}
                  />
                )}

                {showTimePicker && (
                  <DateTimePicker
                    value={dueDate}
                    mode="time"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    themeVariant={isDark ? 'dark' : 'light'}
                    textColor={theme.text.title}
                    onChange={(_e, selected) => {
                      if (Platform.OS !== 'ios') setShowTimePicker(false);
                      if (!selected) return;
                      const next = new Date(dueDate);
                      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
                      setDueDate(next);
                    }}
                  />
                )}

                <View style={s.repeatRow}>
                  {REPEAT_OPTIONS.map((option) => {
                    const active = repeatRule === option.value;
                    return (
                      <TouchableOpacity
                        key={option.value}
                        onPress={() => setRepeatRule(option.value)}
                        style={[
                          s.repeatChip,
                          isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border},
                          active && {backgroundColor: theme.brand.primary, borderColor: theme.brand.primary},
                        ]}
                      >
                        <Text
                          style={[
                            s.repeatChipText,
                            {color: active ? '#fff' : theme.text.muted},
                          ]}
                        >
                          {option.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: {flex: 1},
  header: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12},
  screenTitle: {fontFamily: 'ClashDisplay-Semibold', flex: 1, fontSize: 20, textAlign: 'center'},
  showCompletedBtn: {paddingHorizontal: 16, paddingBottom: 8},
  showCompletedText: {fontSize: 13, fontWeight: '600'},
  list: {paddingHorizontal: 16},
  sectionHeader: {fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 12, marginBottom: 6},
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  checkWrap: {marginRight: 12, paddingTop: 1},
  cardTitle: {fontSize: 15, fontWeight: '700', marginBottom: 2},
  cardNotes: {fontSize: 13, lineHeight: 18, marginTop: 2},
  metaRow: {flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 4},
  metaText: {fontSize: 11, fontWeight: '600'},
  errorText: {fontSize: 13, marginTop: 12, textAlign: 'center'},
  emptyWrap: {alignItems: 'center', marginTop: 80, paddingHorizontal: 32},
  emptyText: {fontSize: 16, fontWeight: '600', marginTop: 12},
  emptySubtext: {fontSize: 13, marginTop: 4, textAlign: 'center'},
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#1D4ED8',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#1D4ED8',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  modalBackdrop: {flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)'},
  modalCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    minHeight: 360,
  },
  modalHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12},
  modalCancel: {fontSize: 15, fontWeight: '500'},
  modalTitle: {fontSize: 16, fontWeight: '700'},
  modalSave: {fontSize: 15, fontWeight: '700'},
  titleInput: {fontSize: 17, fontWeight: '600', paddingVertical: 8},
  notesInput: {fontSize: 15, lineHeight: 21, minHeight: 60, paddingVertical: 4},
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.08)',
    marginTop: 8,
  },
  settingLabelWrap: {flexDirection: 'row', alignItems: 'center', gap: 8},
  settingLabel: {fontSize: 15, fontWeight: '600'},
  dateRow: {flexDirection: 'row', gap: 10, marginBottom: 4},
  dateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.03)',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  dateText: {fontSize: 14, fontWeight: '600'},
  repeatRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12},
  repeatChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.03)',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
  },
  repeatChipText: {fontSize: 13, fontWeight: '600'},
});
