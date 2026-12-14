// What's new, once per release.
//
// Shown on the home screen the first time the app opens after an update. Two
// rules it has to respect to not be annoying:
//
//  * Once per release, not once per launch. The flag is keyed on the release
//    id below, so bumping that id is what makes it appear again — and nothing
//    else does.
//  * Never on top of the first-run tour. A new engineer is seeing all of this
//    for the first time regardless, so showing them a change log would be
//    nonsense. If the dashboard tour has not been seen, this marks itself read
//    and stays out of the way for good.
//
// Keep the list short and in the engineer's words. "Email subjects now lead
// with the property" is useful; "refactored the snapshot resolution" is not.

import {Ionicons} from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {LinearGradient} from 'expo-linear-gradient';
import React, {useEffect, useState} from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Animated, {FadeIn, FadeInDown} from 'react-native-reanimated';
import {UI} from '../constants/theme';
import {useAppTheme} from '../src/context/ThemeContext';

/**
 * Bump this to show the panel again. The date is the release, not today — a
 * version number would need maintaining in two places and this is the thing
 * engineers actually recognise.
 */
const RELEASE_ID = '2026-12-14';
const seenKey = (id: string) => `@whats_new_seen_${id}`;
const DASHBOARD_TOUR_KEY = '@onboarding_seen_dashboard';

interface Item {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}

const ITEMS: Item[] = [
  {
    icon: 'apps-outline',
    title: 'Widgets for your home screen',
    body: 'Hold down on your home screen, tap the + and search GasPilot. Your next job — when it is, who it is and where — plus a shortcut straight into a new certificate, job, invoice or quote. There are Lock Screen ones too.',
  },
  {
    icon: 'timer-outline',
    title: 'The tightness timer follows you',
    body: 'Start the 2-minute timer on a form and it carries on in the Dynamic Island and on your Lock Screen, so you can pocket the phone and watch the gauge.',
  },
  {
    icon: 'calculator-outline',
    title: 'Tightness test calculator',
    body: 'In the Toolbox. Fuel, gauge, meter and pipework in, permissible drop out — worked to IGEM/UP/1B Edition 4, the standard that replaces Edition 3 in September 2026.',
  },
  {
    icon: 'receipt-outline',
    title: 'Invoice straight from a certificate',
    body: 'Open any gas form and tap Create invoice from this. The landlord, the property and a description of the work are filled in for you.',
  },
  {
    icon: 'globe-outline',
    title: 'GasPilot for web',
    body: 'Your diary, jobs, invoices and customers in a browser at gaspilotapp.com — easier for invoicing and editing on a laptop. Jobs and invoices are editable there now, and you can mark things Sent or Paid in one tap.',
  },
  {
    icon: 'checkmark-done-outline',
    title: 'Smaller fixes',
    body: 'Certificate emails lead with the property rather than the reference. Quick Actions shows the form you last issued. The site address no longer overwrites the landlord\'s, invoices stop repeating the street line, and placeholder names like "Homeowner" save properly.',
  },
];

export default function WhatsNew() {
  const {theme, isDark} = useAppTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const [seen, tourSeen] = await AsyncStorage.multiGet([
          seenKey(RELEASE_ID),
          DASHBOARD_TOUR_KEY,
        ]);

        if (seen[1]) return;

        // A first-run engineer gets the tour, not a change log. Mark it read
        // so they are not shown this release's news weeks later.
        if (!tourSeen[1]) {
          await AsyncStorage.setItem(seenKey(RELEASE_ID), '1');
          return;
        }

        if (!cancelled) setVisible(true);
      } catch {
        // Storage unavailable: say nothing rather than show it every launch.
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const dismiss = async () => {
    setVisible(false);
    try {
      await AsyncStorage.setItem(seenKey(RELEASE_ID), '1');
    } catch {
      /* Worst case it appears once more. */
    }
  };

  if (!visible) return null;

  return (
    <Modal transparent animationType="fade" visible statusBarTranslucent onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} />

        <Animated.View
          entering={FadeInDown.duration(220).springify()}
          style={[
            styles.card,
            isDark && {backgroundColor: theme.surface.card, borderColor: theme.surface.border},
          ]}
        >
          <View style={styles.header}>
            <LinearGradient colors={UI.gradients.primary} style={styles.badge}>
              <Ionicons name="sparkles" size={16} color={UI.text.white} />
            </LinearGradient>
            <View style={{flex: 1}}>
              <Text style={[styles.title, isDark && {color: theme.text.title}]}>
                What&rsquo;s new
              </Text>
              <Text style={[styles.subtitle, isDark && {color: theme.text.muted}]}>
                A few things changed while you were working
              </Text>
            </View>
          </View>

          <ScrollView
            style={{maxHeight: 400}}
            contentContainerStyle={{paddingBottom: 4}}
            showsVerticalScrollIndicator={false}
          >
            {ITEMS.map((item, index) => (
              <Animated.View
                key={item.title}
                entering={FadeIn.delay(60 + index * 50).duration(220)}
                style={styles.row}
              >
                <View style={[styles.iconWrap, isDark && {backgroundColor: theme.surface.elevated}]}>
                  <Ionicons name={item.icon} size={17} color={UI.brand.accent} />
                </View>
                <View style={{flex: 1}}>
                  <Text style={[styles.itemTitle, isDark && {color: theme.text.title}]}>
                    {item.title}
                  </Text>
                  <Text style={[styles.itemBody, isDark && {color: theme.text.muted}]}>
                    {item.body}
                  </Text>
                </View>
              </Animated.View>
            ))}
          </ScrollView>

          <TouchableOpacity style={styles.button} onPress={dismiss} activeOpacity={0.85}>
            <LinearGradient
              colors={UI.gradients.primary}
              start={{x: 0, y: 0}}
              end={{x: 1, y: 1}}
              style={styles.buttonInner}
            >
              <Text style={styles.buttonText}>Got it</Text>
            </LinearGradient>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Exported for the Replay Tutorial control, which clears this too. */
export const whatsNewStorageKey = seenKey(RELEASE_ID);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15,23,42,0.55)',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    padding: 20,
  },
  header: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16},
  badge: {width: 34, height: 34, borderRadius: 11, justifyContent: 'center', alignItems: 'center'},
  title: {fontSize: 19, fontWeight: '800', color: UI.text.title, letterSpacing: -0.3},
  subtitle: {fontSize: 13, color: UI.text.muted, marginTop: 1},

  row: {flexDirection: 'row', gap: 12, marginBottom: 16},
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemTitle: {fontSize: 14.5, fontWeight: '700', color: UI.text.title},
  itemBody: {fontSize: 13, lineHeight: 19, color: UI.text.muted, marginTop: 2},

  button: {borderRadius: 13, overflow: 'hidden', marginTop: 4},
  buttonInner: {paddingVertical: 14, alignItems: 'center'},
  buttonText: {color: UI.text.white, fontWeight: '700', fontSize: 15},
});
