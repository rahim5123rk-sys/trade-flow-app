// Tightness test calculator — IGEM/UP/1B Edition 4.
//
// Deliberately a TOOL, not a form field. It lives in the toolbox and writes
// nothing to any certificate. Two reasons that matters:
//
//  * The certificate records what the engineer determined. A calculator that
//    filled that in would put its own arithmetic on a signed safety document,
//    and the signature would be covering a result nobody checked.
//  * The volume figures behind it are corroborated rather than read from the
//    standard's Table 1, which is stated on screen. An engineer can weigh that
//    when using a tool. They cannot weigh it after a form has silently
//    recorded a pass.
//
// So: work it out here, then tick the box on the form yourself.

import {Ionicons} from '@expo/vector-icons';
import {router} from 'expo-router';
import React, {useMemo, useState} from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {GlassIconButton} from '../../../components/GlassIconButton';
import {SelectField} from '../../../components/forms/SelectField';
import {UI} from '../../../constants/theme';
import {useAppTheme} from '../../../src/context/ThemeContext';
import {
  assessTightnessTest,
  calculateInstallationVolume,
  perceptibleThresholdMbar,
  type FuelGas,
  type GaugeType,
  type InstallationType,
  type PipeSection,
} from '../../../src/utils/tightnessTest';
import {IGEM_UP_1B_EDITION_4} from '../../../src/utils/tightnessTables';

const TABLES = IGEM_UP_1B_EDITION_4;

const prettyMeter = (key: string) => (key === 'none' ? 'No meter / AECV' : key);

// The tables carry the display names now that sizes are not all copper —
// "steel_three_quarter" does not survive a string replace.
const prettyPipe = (key: string) => TABLES.pipeLabel[key] ?? key;

const FUELS: Array<{value: FuelGas; label: string}> = [
  {value: 'natural_gas', label: 'Natural gas'},
  {value: 'lpg_propane', label: 'Propane'},
  {value: 'lpg_butane', label: 'Butane'},
  {value: 'lpg_air', label: 'LPG/air'},
];

const INSTALLATION_TYPES: Array<{value: InstallationType; label: string; note: string}> = [
  {value: 'existing_appliances', label: 'Existing appliances', note: 'Permissible limits apply'},
  {value: 'pipework_only', label: 'Pipework only', note: 'No perceptible movement'},
  {value: 'new_appliances_only', label: 'New appliances only', note: 'No perceptible movement'},
];

const METER_OPTIONS = Object.keys(TABLES.meterVolume).map(value => ({
  value,
  label: prettyMeter(value),
  note: value === 'none' ? undefined : `${TABLES.meterVolume[value]} m\u00b3`,
}));
const GAUGES = [
  {value: 'water', label: 'Fluid (water) gauge', note: '0.25 mbar threshold'},
  {value: 'electronic', label: 'Electronic manometer', note: '0.25 mbar threshold'},
  {value: 'electronic_1dp', label: 'Electronic manometer (1 d.p.)', note: '0.2 mbar threshold'},
];

const PIPE_OPTIONS = Object.keys(TABLES.pipeVolumePerMetre)
  .map(value => ({value, label: TABLES.pipeLabel[value] ?? value}));


export default function TightnessTestCalculator() {
  const {theme, isDark} = useAppTheme();
  const insets = useSafeAreaInsets();

  const [fuelGas, setFuelGas] = useState<FuelGas>('natural_gas');
  // One control on screen, two values to the engine: the resolution only
  // means anything for an electronic gauge, and asking separately made the
  // 0.2 mbar case something you had to know to go looking for.
  const [gaugeChoice, setGaugeChoice] = useState('electronic');
  const gaugeType: GaugeType = gaugeChoice === 'water' ? 'water' : 'electronic';
  const oneDecimal = gaugeChoice === 'electronic_1dp';
  // Shown under the picker, so the threshold a verdict turns on is never a
  // hidden consequence of a dropdown.
  const thresholdMbar = perceptibleThresholdMbar(gaugeType, oneDecimal);
  const [installationType, setInstallationType] = useState<InstallationType>('existing_appliances');
  const [meterType, setMeterType] = useState(METER_OPTIONS[0]?.value ?? 'U6');
  const [sections, setSections] = useState<PipeSection[]>([{size: PIPE_OPTIONS[0]?.value ?? '', length: 0}]);

  const [letBy, setLetBy] = useState('0');
  const [drop, setDrop] = useState('');
  const [pipeworkOnly, setPipeworkOnly] = useState('');
  const [cannotIsolate, setCannotIsolate] = useState(false);
  const [smell, setSmell] = useState<boolean | undefined>(undefined);

  const num = (value: string): number | null => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = parseFloat(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const volume = useMemo(
    () => calculateInstallationVolume({meterType, pipeSections: sections}, TABLES),
    [meterType, sections],
  );

  const assessment = useMemo(() => assessTightnessTest({
    fuelGas,
    gaugeType,
    electronicReadsOneDecimal: gaugeType === 'electronic' && oneDecimal,
    installationType,
    meterType,
    pipeSections: sections,
    letByMovementMbar: num(letBy),
    observedDropMbar: num(drop),
    pipeworkOnlyDropMbar: pipeworkOnly.trim() ? num(pipeworkOnly) : undefined,
    appliancesCannotBeIsolated: cannotIsolate,
    smellOfGas: smell,
  }, TABLES), [
    fuelGas, gaugeType, oneDecimal, installationType, meterType, sections,
    letBy, drop, pipeworkOnly, cannotIsolate, smell,
  ]);

  const tone = {
    pass: {bg: '#ECFDF5', fg: '#047857', icon: 'checkmark-circle' as const},
    fail: {bg: '#FEF2F2', fg: UI.brand.danger, icon: 'close-circle' as const},
    pipework_only_retest_required: {bg: '#FFF7ED', fg: '#B45309', icon: 'alert-circle' as const},
    outside_tables: {bg: '#F1F5F9', fg: UI.text.body, icon: 'help-circle' as const},
    incomplete: {bg: '#F1F5F9', fg: UI.text.muted, icon: 'ellipsis-horizontal-circle' as const},
  }[assessment.verdict];

  const Chip = ({label, active, onPress, note}: {
    label: string; active: boolean; onPress: () => void; note?: string;
  }) => (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[
        s.chip,
        isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border},
        active && {backgroundColor: UI.brand.primary, borderColor: UI.brand.primary},
      ]}
    >
      <Text style={[
        s.chipText,
        isDark && {color: theme.text.body},
        active && {color: '#fff'},
      ]}>{label}</Text>
      {note ? (
        <Text style={[
          s.chipNote,
          isDark && {color: theme.text.muted},
          active && {color: 'rgba(255,255,255,0.85)'},
        ]}>{note}</Text>
      ) : null}
    </TouchableOpacity>
  );

  const Field = ({label, value, onChange, placeholder}: {
    label: string; value: string; onChange: (v: string) => void; placeholder?: string;
  }) => (
    <View style={{flex: 1}}>
      <Text style={[s.label, {color: theme.text.muted}]}>{label}</Text>
      <TextInput
        style={[s.input, isDark && {
          backgroundColor: theme.surface.elevated,
          borderColor: theme.surface.border,
          color: theme.text.title,
        }]}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={isDark ? theme.text.placeholder : UI.text.muted}
      />
    </View>
  );

  return (
    <View style={{flex: 1}}>
      <LinearGradient
        colors={isDark ? theme.gradients.appBackground : UI.gradients.appBackground}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardAvoidingView style={{flex: 1}} behavior={undefined}>
        <ScrollView
          contentContainerStyle={{paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 100}}
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <View style={s.header}>
            <GlassIconButton onPress={() => router.back()} />
            <View style={{flex: 1}}>
              <Text style={[s.title, {color: theme.text.title}]}>Tightness Test</Text>
              <Text style={[s.subtitle, {color: theme.text.muted}]}>IGEM/UP/1B Edition 4</Text>
            </View>
          </View>

          {/* The verdict leads, because it is what the engineer came for. */}
          <View style={[s.verdict, {backgroundColor: isDark ? theme.surface.card : tone.bg}]}>
            <Ionicons name={tone.icon} size={22} color={tone.fg} />
            <View style={{flex: 1}}>
              <Text style={[s.verdictText, {color: tone.fg}]}>{assessment.summary}</Text>
              {assessment.requiredActions.map(action => (
                <Text key={action} style={[s.action, {color: isDark ? theme.text.body : UI.text.body}]}>
                  •  {action}
                </Text>
              ))}
            </View>
          </View>

          <Section title="Gas and gauge" theme={theme}>
            <SelectField
              label="Fuel gas"
              value={fuelGas}
              options={FUELS}
              onChange={v => setFuelGas(v as typeof fuelGas)}
            />

            {/* The gauge and its resolution are one choice, not two. They were
                a pair of chips plus a conditional third, which made the
                0.2 mbar case something you had to know to go looking for. */}
            <View style={{marginTop: 12}}>
              <SelectField
                label="Gauge"
                value={gaugeChoice}
                options={GAUGES}
                onChange={setGaugeChoice}
              />
            </View>

            <Text style={[s.reason, {color: theme.text.muted, marginTop: 10}]}>
              Perceptible movement for this gauge: {thresholdMbar} mbar
            </Text>
          </Section>

          <Section title="What is connected" theme={theme}>
            <View style={s.row}>
              {INSTALLATION_TYPES.map(t => (
                <Chip key={t.value} label={t.label} note={t.note}
                  active={installationType === t.value}
                  onPress={() => setInstallationType(t.value)} />
              ))}
            </View>
            {installationType === 'existing_appliances' && (
              <View style={s.row}>
                <Chip label="Appliances cannot be isolated" note="Stricter: no movement allowed"
                  active={cannotIsolate} onPress={() => setCannotIsolate(v => !v)} />
              </View>
            )}
          </Section>

          <Section title="Installation volume" theme={theme}>
            <SelectField
              label="Meter"
              value={meterType}
              options={METER_OPTIONS}
              onChange={setMeterType}
            />

            <Text style={[s.label, {color: theme.text.muted, marginTop: 14}]}>Pipework</Text>

            {/* One card per run. Flattened into a single row these blurred
                together the moment there was more than one, and on a job with
                four runs there was no telling which length belonged to which
                diameter. */}
            {sections.map((section, index) => (
              <View
                key={index}
                style={[
                  s.pipeCard,
                  isDark && {
                    backgroundColor: theme.surface.elevated,
                    borderColor: theme.surface.border,
                  },
                ]}
              >
                <View style={s.pipeHead}>
                  <Text style={[s.pipeTitle, {color: theme.text.muted}]}>
                    Section {index + 1}
                  </Text>
                  {sections.length > 1 && (
                    <TouchableOpacity
                      onPress={() => setSections(list => list.filter((_, i) => i !== index))}
                      hitSlop={10}
                    >
                      <Ionicons name="close-circle" size={19} color={theme.text.muted} />
                    </TouchableOpacity>
                  )}
                </View>

                <SelectField
                  compact
                  label="Pipe diameter"
                  value={section.size}
                  options={PIPE_OPTIONS}
                  onChange={size => setSections(list => list.map(
                    (sec, i) => (i === index ? {...sec, size} : sec)))}
                />

                <View style={s.lengthRow}>
                  <Text style={[s.lengthLabel, {color: theme.text.muted}]}>Length</Text>
                  <TextInput
                    style={[s.input, s.lengthInput, isDark && {
                      backgroundColor: theme.surface.base,
                      borderColor: theme.surface.border,
                      color: theme.text.title,
                    }]}
                    value={section.length ? String(section.length) : ''}
                    onChangeText={text => setSections(list => list.map(
                      (sec, i) => (i === index ? {...sec, length: parseFloat(text) || 0} : sec)))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={isDark ? theme.text.placeholder : UI.text.muted}
                  />
                  <Text style={[s.lengthUnit, {color: theme.text.muted}]}>metres</Text>
                </View>
              </View>
            ))}

            <TouchableOpacity
              onPress={() => setSections(list => [...list, {size: PIPE_OPTIONS[0]?.value ?? '', length: 0}])}
              style={s.addRow}
            >
              <Ionicons name="add-circle-outline" size={17} color={UI.brand.primary} />
              <Text style={[s.addText, {color: UI.brand.primary}]}>Add pipe section</Text>
            </TouchableOpacity>

            <View style={[s.ivBox, isDark && {backgroundColor: theme.surface.elevated}]}>
              <Text style={[s.ivLabel, {color: theme.text.muted}]}>Installation Volume</Text>
              <Text style={[s.ivValue, {color: theme.text.title}]}>
                {volume.unknown.length ? '—' : `${volume.total} m³`}
              </Text>
            </View>
          </Section>

          <Section title="Readings" theme={theme}>
            <View style={s.row}>
              <Field label="Let-by (mbar)" value={letBy} onChange={setLetBy} placeholder="0" />
              <Field label="Test drop (mbar)" value={drop} onChange={setDrop} placeholder="0" />
            </View>
            {assessment.verdict === 'pipework_only_retest_required'
              || pipeworkOnly.trim().length > 0 ? (
              <View style={s.row}>
                <Field
                  label="Pipework-only drop (mbar)"
                  value={pipeworkOnly}
                  onChange={setPipeworkOnly}
                  placeholder="after isolating appliances"
                />
              </View>
            ) : null}
            <View style={s.row}>
              <Chip label="No smell of gas" active={smell === false} onPress={() => setSmell(false)} />
              <Chip label="Smell of gas" active={smell === true} onPress={() => setSmell(true)} />
            </View>
          </Section>

          {assessment.reasoning.length > 0 && (
            <Section title="How that was worked out" theme={theme}>
              {assessment.reasoning.map(line => (
                <Text key={line} style={[s.reason, {color: theme.text.muted}]}>•  {line}</Text>
              ))}
            </Section>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Section({title, theme, children}: {title: string; theme: any; children: React.ReactNode}) {
  return (
    <View style={s.section}>
      <Text style={[s.sectionTitle, {color: theme.text.title}]}>{title}</Text>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  header: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16},
  title: {fontFamily: 'ClashDisplay-Semibold', fontSize: 24, letterSpacing: -0.4},
  subtitle: {fontSize: 12.5, marginTop: 1},

  verdict: {
    flexDirection: 'row', gap: 10, padding: 14, borderRadius: 16, marginBottom: 18,
    alignItems: 'flex-start',
  },
  verdictText: {fontSize: 14.5, fontWeight: '700', lineHeight: 20},
  action: {fontSize: 13, lineHeight: 19, marginTop: 4},

  section: {marginBottom: 18},
  sectionTitle: {fontSize: 15, fontWeight: '700', marginBottom: 8},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8},

  chip: {
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 11,
    borderWidth: 1, borderColor: UI.surface.divider, backgroundColor: '#fff',
  },
  chipText: {fontSize: 13.5, fontWeight: '600', color: UI.text.body},
  chipNote: {fontSize: 10.5, color: UI.text.muted, marginTop: 1},

  label: {fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4},
  input: {
    backgroundColor: '#fff', borderWidth: 1, borderColor: UI.surface.divider,
    borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15,
    color: UI.text.title,
  },

  addRow: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8},
  addText: {fontSize: 13.5, fontWeight: '700'},

  ivBox: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: '#F8FAFC', borderRadius: 12, padding: 12, marginTop: 6,
  },
  ivLabel: {fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4},
  ivValue: {fontSize: 17, fontWeight: '800'},

  reason: {fontSize: 12.5, lineHeight: 19},

  pipeCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: UI.surface.divider,
    borderRadius: 14,
    padding: 12,
    gap: 10,
    marginBottom: 10,
  },
  pipeHead: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  pipeTitle: {
    fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4,
  },
  lengthRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  lengthLabel: {
    fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4,
  },
  lengthInput: {flex: 1, textAlign: 'right', paddingVertical: 9},
  lengthUnit: {fontSize: 13, fontWeight: '600'},
});
