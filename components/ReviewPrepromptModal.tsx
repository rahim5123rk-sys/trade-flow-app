// Soft pre-prompt: "Enjoying GasPilot?" → "Yes" / "Not really".
// On "Yes" we trigger Apple's native review prompt (best-quality reviews).
// On "Not really" we open a feedback path so they don't take frustration to
// the App Store. Either way we mark the state so we don't keep asking.

import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import React from 'react';
import {
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { UI } from '../constants/theme';
import { useAppTheme } from '../src/context/ThemeContext';
import {
  markPrepromptShown,
  markReviewDeclined,
  triggerNativeReviewPrompt,
} from '../src/services/reviewPrompt';

type Props = {
  visible: boolean;
  /** Email to open in mailto: when user gives negative feedback. */
  feedbackEmail?: string;
  onClose: () => void;
};

export default function ReviewPrepromptModal({
  visible,
  feedbackEmail = 'support@gaspilotapp.com',
  onClose,
}: Props) {
  const { theme, isDark } = useAppTheme();

  // Mark "shown" once when the modal opens, so cooldown / MAX_ASKS apply
  // regardless of which path the user takes.
  React.useEffect(() => {
    if (visible) {
      Haptics.selectionAsync().catch(() => {});
      markPrepromptShown().catch(() => {});
    }
  }, [visible]);

  const handleYes = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    onClose();
    // Let the close animation play before the native prompt appears.
    setTimeout(() => { void triggerNativeReviewPrompt(); }, 250);
  };

  const handleNo = async () => {
    Haptics.selectionAsync().catch(() => {});
    await markReviewDeclined();
    onClose();
    // Open an email so they can vent constructively rather than via the store.
    const subject = encodeURIComponent('GasPilot feedback');
    const body = encodeURIComponent("Tell us what we can improve — we read every message.");
    Linking.openURL(`mailto:${feedbackEmail}?subject=${subject}&body=${body}`).catch(() => {});
  };

  return (
    <Modal transparent animationType="fade" visible={visible} statusBarTranslucent>
      <View style={s.backdrop}>
        {Platform.OS === 'ios' ? (
          <BlurView
            tint={isDark ? 'dark' : 'systemThinMaterialLight'}
            intensity={45}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} />
        )}

        <Animated.View
          entering={FadeInDown.duration(220)}
          style={[s.card, isDark && { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}
        >
          <Animated.View entering={ZoomIn.duration(220).delay(40)} style={s.iconRing}>
            <Ionicons name="heart" size={36} color={UI.brand.primary} />
          </Animated.View>

          <Text style={[s.title, isDark && { color: theme.text.title }]}>Enjoying GasPilot?</Text>
          <Text style={[s.message, isDark && { color: theme.text.body }]}>
            We'd love to hear what you think — it helps the whole team.
          </Text>

          <TouchableOpacity onPress={handleYes} style={s.primaryBtn} activeOpacity={0.85}>
            <Ionicons name="star" size={18} color="#fff" />
            <Text style={s.primaryText}>Yes, I like it</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={handleNo} style={s.secondaryBtn} activeOpacity={0.7}>
            <Text style={[s.secondaryText, isDark && { color: theme.text.muted }]}>Not really — tell us why</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#fff',
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.06)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 24,
    elevation: 14,
  },
  iconRing: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: UI.brand.primary + '18',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: UI.text.title,
    marginBottom: 8,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  message: {
    fontSize: 15,
    color: UI.text.body,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 20,
    fontWeight: '500',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 26,
    borderRadius: 14,
    backgroundColor: UI.brand.primary,
    width: '100%',
  },
  primaryText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 16,
  },
  secondaryBtn: {
    paddingVertical: 14,
    paddingHorizontal: 26,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: {
    color: UI.text.muted,
    fontWeight: '600',
    fontSize: 14,
  },
});
