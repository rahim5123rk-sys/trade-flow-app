import {Ionicons} from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import {File, Paths} from 'expo-file-system/next';
import * as ImagePicker from 'expo-image-picker';
import {LinearGradient} from 'expo-linear-gradient';
import {router} from 'expo-router';
import * as Sharing from 'expo-sharing';
import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import Animated, {FadeInDown} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {WebView} from 'react-native-webview';
import Onboarding, {OnboardingTip, resetAllOnboarding} from '../../../components/Onboarding';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {whatsNewStorageKey} from '../../../components/WhatsNew';
import ProPaywallModal from '../../../components/ProPaywallModal';
import {Colors, UI} from '../../../constants/theme';
import {supabase} from '../../../src/config/supabase';
import {useAuth} from '../../../src/context/AuthContext';
import {useOfflineMode} from '../../../src/context/OfflineContext';
import {useSubscription} from '../../../src/context/SubscriptionContext';
import {useAppTheme} from '../../../src/context/ThemeContext';
import {
  bulkSyncAllJobs,
  clearAllGasPilotEvents,
  isCalendarSyncEnabled,
  requestCalendarPermission,
  setCalendarSyncEnabled,
} from '../../../src/services/calendarSync';
import {getSignedUrl, uploadImage} from '../../../src/services/storage';
import {alertError} from '../../../src/utils/errorAlert';
import {switchColors} from '../../../src/utils/switchColors';

const SETTINGS_TIPS: OnboardingTip[] = [
  {
    title: 'Settings & Profile',
    description: 'Your company info, Gas Safe details, signature and invoice defaults all live here.',
    icon: 'settings-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#1D4ED8',
  },
  {
    // The first thing a new engineer must do, and nothing they produce is
    // valid without it, so it leads.
    title: 'Add your Gas Safe details first',
    description: 'Open User Details and enter your name, Gas Safe registration number, licence and OFTEC number. These print on every certificate you issue, so fill them in before your first job.',
    icon: 'shield-checkmark-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#B42318',
    hint: 'Details → User Details, at the top of this screen.',
  },
  {
    title: 'Company Details',
    description: 'Open Company Details to add your company name, address, phone and email. These appear on your invoices and quotes.',
    icon: 'business-outline',
    // No arrow: this is a row in a scrolling list, so there is no fixed place
    // on screen to point at. The row is named instead.
    position: 'center',
    arrowDirection: 'none',
    accent: '#7C3AED',
  },
  {
    title: 'Your Signature',
    description: 'Under My Signature, draw your signature once and it goes on all your documents automatically.',
    icon: 'create-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#059669',
  },
  {
    title: 'Invoice Defaults',
    description: 'Set your payment terms and bank details under Invoice Defaults, so every invoice is ready to send.',
    icon: 'receipt-outline',
    position: 'center',
    arrowDirection: 'none',
    accent: '#D97706',
  },
];

const GLASS_BG = UI.glass.bg;
const GLASS_BORDER = UI.glass.border;

// --- Signature Constants & HTML ---
const SIG_HEIGHT = 160;
const sigCanvasHTML = `
<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>
  * { margin:0; padding:0; }
  body { background: #fff; overflow: hidden; touch-action: none; }
  canvas { display: block; width: 100%; height: ${SIG_HEIGHT}px; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
  const c = document.getElementById('c');
  const ctx = c.getContext('2d');
  c.width = c.offsetWidth * 2;
  c.height = c.offsetHeight * 2;
  ctx.scale(2, 2);
  ctx.strokeStyle = '${UI.text.body}';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let drawing = false;
  let paths = [];
  let current = [];
  function getPos(e) {
    const t = e.touches ? e.touches[0] : e;
    const r = c.getBoundingClientRect();
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }
  c.addEventListener('touchstart', (e) => { e.preventDefault(); drawing = true; const p = getPos(e); current = [p]; ctx.beginPath(); ctx.moveTo(p.x, p.y); });
  c.addEventListener('touchmove', (e) => { e.preventDefault(); if (!drawing) return; const p = getPos(e); current.push(p); ctx.lineTo(p.x, p.y); ctx.stroke(); });
  c.addEventListener('touchend', (e) => { e.preventDefault(); drawing = false; if (current.length > 0) paths.push([...current]); current = []; });
  window.clearCanvas = function() { ctx.clearRect(0, 0, c.width, c.height); paths = []; current = []; window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'cleared' })); };
  window.getSignature = function() {
    if (paths.length === 0) { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'empty' })); return; }
    const dataUrl = c.toDataURL('image/png');
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'signature', data: dataUrl }));
  };
</script>
</body>
</html>
`;

// --- Reusable Components ---

const SectionHeader = ({title}: {title: string}) => {
  const {theme} = useAppTheme();
  return (
    <Text style={[styles.sectionHeader, {color: theme.text.muted}]}>{title}</Text>
  );
};

const SettingRow = ({
  icon,
  label,
  value,
  isDestructive,
  onPress,
  hasToggle,
  toggleValue,
  onToggle,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  isDestructive?: boolean;
  onPress?: () => void;
  hasToggle?: boolean;
  toggleValue?: boolean;
  onToggle?: (val: boolean) => void;
}) => {
  const {theme, isDark} = useAppTheme();
  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={hasToggle ? 1 : 0.7}
      disabled={hasToggle && !onPress}
    >
      <View style={styles.iconBox}>
        <Ionicons
          name={icon}
          size={20}
          color={isDestructive ? UI.brand.danger : theme.text.secondary}
        />
      </View>
      <View style={styles.rowContent}>
        <Text style={[styles.rowLabel, {color: theme.text.title}, isDestructive && {color: Colors.danger}]}>
          {label}
        </Text>
        {value && <Text style={[styles.rowValue, {color: theme.text.muted}]}>{value}</Text>}
      </View>
      {hasToggle ? (
        <Switch
          value={toggleValue}
          onValueChange={onToggle}
          {...switchColors(isDark)}
        />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={theme.surface.border} />
      )}
    </TouchableOpacity>
  );
};

const InputField = ({
  label,
  value,
  onChange,
  icon,
  placeholder,
  multiline = false,
  minHeight,
  autoCapitalize = 'none',
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  icon?: keyof typeof Ionicons.glyphMap;
  placeholder: string;
  multiline?: boolean;
  minHeight?: number;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric';
}) => {
  const {theme, isDark} = useAppTheme();
  return (
    <View style={styles.inputContainer}>
      <Text style={[styles.inputLabel, {color: theme.text.body}]}>{label}</Text>
      <View style={[styles.inputWrapper, multiline && {alignItems: 'flex-start'}, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}>
        {icon && (
          <Ionicons
            name={icon}
            size={20}
            color={theme.text.muted}
            style={{marginRight: 10, marginTop: multiline ? 8 : 0}}
          />
        )}
        <TextInput
          style={[
            styles.input,
            {color: theme.text.title},
            multiline && styles.textArea,
            minHeight ? {minHeight} : {}
          ]}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={theme.text.placeholder}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          keyboardType={keyboardType}
        />
      </View>
    </View>
  );
};

// --- Main Screen ---

export default function SettingsScreen() {
  const {user, userProfile, signOut, refreshProfile, reminderDaysBefore} = useAuth();
  const {offlineModeEnabled, setOfflineModeEnabled} = useOfflineMode();
  const {isDark, toggleTheme, theme, colors, preference, setPreference} = useAppTheme();
  const {isPro} = useSubscription();
  const appVersion = Constants.expoConfig?.version || '1.0.1';
  const isAdmin = userProfile?.role === 'admin';
  const insets = useSafeAreaInsets();
  const [showPaywall, setShowPaywall] = useState(false);
  const [paywallFeature, setPaywallFeature] = useState({ title: '', description: '' });
  const sigWebViewRef = useRef<WebView>(null);
  const workerSigWebViewRef = useRef<WebView>(null);

  // Loading States
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Data States
  const [workerCount, setWorkerCount] = useState(0);
  const [displayName, setDisplayName] = useState('');

  // Company Fields
  const [companyName, setCompanyName] = useState('');
  const [companyAddress, setCompanyAddress] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [companyTrade, setCompanyTrade] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  // Invoice & Signature Fields
  const [invoiceTerms, setInvoiceTerms] = useState('14 days');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [savedSignatureBase64, setSavedSignatureBase64] = useState<string | null>(null);
  const [showSignaturePad, setShowSignaturePad] = useState(false);

  // Worker Signature
  const [workerSignatureBase64, setWorkerSignatureBase64] = useState<string | null>(null);
  const [showWorkerSignaturePad, setShowWorkerSignaturePad] = useState(false);
  const [isSavingWorkerSig, setIsSavingWorkerSig] = useState(false);

  // Email Preferences
  const [ccEngineerOnEmails, setCcEngineerOnEmails] = useState(false);

  // Preferences
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [calendarSyncOn, setCalendarSyncOn] = useState(false);
  const [calendarSyncLoading, setCalendarSyncLoading] = useState(false);
  const [reminderDaysInput, setReminderDaysInput] = useState(String(reminderDaysBefore));

  useEffect(() => {
    isCalendarSyncEnabled().then(setCalendarSyncOn);
  }, []);

  useEffect(() => {
    setReminderDaysInput(String(reminderDaysBefore));
  }, [reminderDaysBefore]);

  useEffect(() => {
    if (userProfile) {
      setDisplayName(userProfile.display_name || '');
      loadCompanyData();
      loadWorkerCount();
    } else {
      setIsLoading(false);
    }
  }, [userProfile]);

  const loadCompanyData = async () => {
    if (!userProfile?.company_id) {
      setIsLoading(false);
      return;
    }

    try {
      const {data} = await supabase
        .from('companies')
        .select('*')
        .eq('id', userProfile.company_id)
        .single();

      if (data) {
        setCompanyName(data.name || '');
        setCompanyAddress(data.address || '');
        setCompanyEmail(data.email || '');
        setCompanyPhone(data.phone || '');
        setCompanyTrade(data.trade || '');

        // Resolve private storage ref to signed URL for display
        if (data.logo_url) {
          const signed = await getSignedUrl(data.logo_url);
          setLogoUrl(signed);
        } else {
          setLogoUrl('');
        }

        // Load Settings JSON
        const s = data.settings || {};
        if (s.invoiceTerms) setInvoiceTerms(s.invoiceTerms);
        if (s.invoiceNotes) setInvoiceNotes(s.invoiceNotes);
        if (s.signatureBase64) setSavedSignatureBase64(s.signatureBase64);
        if (s.ccEngineerOnEmails !== undefined) setCcEngineerOnEmails(!!s.ccEngineerOnEmails);

        // Load worker signature (keyed by user ID)
        if (!isAdmin && userProfile?.id) {
          const workerSig = s.signaturesById?.[userProfile.id];
          if (workerSig) setWorkerSignatureBase64(workerSig);
        }
      }
    } catch (error) {
      console.error('Failed to load company data:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadWorkerCount = async () => {
    if (!userProfile?.company_id) return;
    const {count} = await supabase
      .from('profiles')
      .select('id', {count: 'exact', head: true})
      .eq('company_id', userProfile.company_id)
      .eq('role', 'worker');
    setWorkerCount(count || 0);
  };

  // --- Signature Logic ---
  const handleWebViewMessage = (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'signature' && msg.data) {
        setSavedSignatureBase64(msg.data);
        setShowSignaturePad(false);
      }
    } catch (e) { }
  };

  const saveSignature = () => {
    sigWebViewRef.current?.injectJavaScript('window.getSignature(); true;');
  };

  const clearSignature = () => {
    setSavedSignatureBase64(null);
    setShowSignaturePad(false);
  };

  // --- Worker Signature Logic ---
  const handleSaveWorkerSignature = async (sig: string | null) => {
    if (!userProfile?.company_id || !userProfile?.id) return;
    setIsSavingWorkerSig(true);
    try {
      const {data: currentData} = await supabase.from('companies').select('settings').eq('id', userProfile.company_id).single();
      const currentSettings = currentData?.settings || {};
      await supabase.from('companies').update({
        settings: {
          ...currentSettings,
          signaturesById: {
            ...(currentSettings.signaturesById || {}),
            [userProfile.id]: sig,
          },
        },
      }).eq('id', userProfile.company_id);
      Alert.alert('Saved', 'Your signature has been saved.');
    } catch {
      Alert.alert('Error', 'Could not save signature.');
    } finally {
      setIsSavingWorkerSig(false);
    }
  };

  const clearWorkerSignature = async () => {
    setWorkerSignatureBase64(null);
    setShowWorkerSignaturePad(false);
    await handleSaveWorkerSignature(null);
  };

  const handleWorkerWebViewMessage = (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'signature' && msg.data) {
        setWorkerSignatureBase64(msg.data);
        setShowWorkerSignaturePad(false);
        handleSaveWorkerSignature(msg.data);
      }
    } catch (e) { }
  };

  const saveWorkerSignature = () => {
    workerSigWebViewRef.current?.injectJavaScript('window.getSignature(); true;');
  };

  // --- Image Upload ---
  const handleLogoUpload = async () => {
    const {status} = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow access to your photos.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0].uri) {
      setIsUploading(true);
      try {
        const storageRef = await uploadImage(result.assets[0].uri, 'logos');
        // Store the storage ref in DB, resolve signed URL for display
        await supabase
          .from('companies')
          .update({logo_url: storageRef})
          .eq('id', userProfile!.company_id);
        const signedUrl = await getSignedUrl(storageRef);
        setLogoUrl(signedUrl);
      } catch (error) {
        Alert.alert('Upload Failed', 'Could not upload image.');
      } finally {
        setIsUploading(false);
      }
    }
  };

  // --- Save All ---
  const handleSaveChanges = async () => {
    setIsSaving(true);
    try {
      // Update settings
      if (userProfile?.company_id) {
        const {data: currentData} = await supabase.from('companies').select('settings').eq('id', userProfile.company_id).single();
        const currentSettings = currentData?.settings || {};

        await supabase
          .from('companies')
          .update({
            name: companyName,
            address: companyAddress,
            email: companyEmail.trim(),
            phone: companyPhone,
            trade: companyTrade,
            settings: {
              ...currentSettings,
              invoiceTerms,
              invoiceNotes,
              signatureBase64: savedSignatureBase64,
              ccEngineerOnEmails,
            },
          })
          .eq('id', userProfile.company_id);
      }
      Alert.alert('Success', 'Settings saved successfully.');
    } catch (error: any) {
      alertError(error.message, 'save your settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Sign Out', style: 'destructive', onPress: async () => {await signOut(); router.replace('/(auth)/login');}},
    ]);
  };

  /**
   * Show the walkthrough again.
   *
   * The tour's own closing step has always said "head to Settings and tap
   * Replay tour", and resetAllOnboarding has always been exported — but
   * nothing ever called it, so the button it pointed at did not exist and a
   * tour could only ever be seen once per install.
   */
  const handleReplayTour = () => {
    Alert.alert(
      'Replay the tutorial?',
      'The walkthrough will show again on the home screen and here in Settings.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Replay',
          onPress: async () => {
            await resetAllOnboarding();
            // The what's-new panel defers to the tour, so clearing one without
            // the other would leave it suppressed for good.
            try {
              await AsyncStorage.removeItem(whatsNewStorageKey);
            } catch {
              /* Not worth failing the replay over. */
            }
            router.replace('/(app)/dashboard' as any);
          },
        },
      ],
    );
  };

  const handleCallSupport = () => {
    Linking.openURL('tel:074804561846').catch(() => {
      Alert.alert('Unavailable', 'Calling is not available on this device.');
    });
  };

  const handleEmailSupport = () => {
    Linking.openURL('mailto:blueflameworc@gmail.com').catch(() => {
      Alert.alert('Unavailable', 'Email is not available on this device.');
    });
  };

  const handleSuggestions = () => {
    const subject = encodeURIComponent('GasPilot suggestion');
    const body = encodeURIComponent('Hi, I would like to suggest:\n\n');
    Linking.openURL(`mailto:blueflameworc@gmail.com?subject=${subject}&body=${body}`).catch(() => {
      Alert.alert('Unavailable', 'Email is not available on this device.');
    });
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete My Account',
      'This will permanently delete your account and all associated data. This action cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Are you absolutely sure?',
              'Type DELETE to confirm. All your data including customers, jobs, documents and certificates will be permanently removed.',
              [
                {text: 'Cancel', style: 'cancel'},
                {
                  text: 'Yes, Delete Everything',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      const userId = user?.id;
                      const companyId = userProfile?.company_id;

                      if (!userId) return;

                      // Best-effort storage cleanup BEFORE deleting
                      // (session will be invalidated by the RPC)
                      if (userProfile?.role === 'admin' && companyId) {
                        try {
                          // Delete only this company's job photos (looked up from job records)
                          const {data: jobsWithPhotos} = await supabase
                            .from('jobs')
                            .select('photos')
                            .eq('company_id', companyId)
                            .not('photos', 'is', null);
                          const photoPaths: string[] = [];
                          for (const j of (jobsWithPhotos || [])) {
                            for (const ref of (j.photos || [])) {
                              const colonIdx = (ref as string).indexOf(':');
                              if (colonIdx !== -1 && !(ref as string).includes('://')) {
                                photoPaths.push((ref as string).slice(colonIdx + 1));
                              }
                            }
                          }
                          if (photoPaths.length > 0) {
                            await supabase.storage.from('job-photos').remove(photoPaths);
                          }

                          // Delete this company's logo (referenced in the company record)
                          const {data: co} = await supabase
                            .from('companies')
                            .select('logo_url')
                            .eq('id', companyId)
                            .single();
                          if (co?.logo_url) {
                            const colonIdx = (co.logo_url as string).indexOf(':');
                            const logoPath = colonIdx !== -1 && !(co.logo_url as string).includes('://')
                              ? (co.logo_url as string).slice(colonIdx + 1)
                              : null;
                            if (logoPath) {
                              await supabase.storage.from('logos').remove([logoPath]);
                            }
                          }

                          // Delete all CP12 PDFs stored under this company's folder
                          const {data: cp12Files} = await supabase.storage
                            .from('cp12-pdfs')
                            .list(companyId, {limit: 1000});
                          if (cp12Files && cp12Files.length > 0) {
                            await supabase.storage.from('cp12-pdfs').remove(
                              cp12Files.map(f => `${companyId}/${f.name}`),
                            );
                          }
                        } catch {
                          // Storage cleanup is best-effort
                        }
                      }

                      // Atomic server-side deletion (handles DB cascade + auth.users removal)
                      const {error: rpcError} = await supabase.rpc('delete_user_account');
                      if (rpcError) throw rpcError;

                      // Sign out locally and redirect
                      await supabase.auth.signOut();
                      router.replace('/(auth)/login');
                      Alert.alert('Account Deleted', 'Your account and data have been permanently deleted.');
                    } catch (error: any) {
                      alertError(error.message, 'delete your account');
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  const handleExportData = async () => {
    try {
      const userId = user?.id;
      const companyId = userProfile?.company_id;
      if (!userId || !companyId) {
        Alert.alert('Error', 'No active session.');
        return;
      }

      Alert.alert('Export Data', 'This will generate a JSON file with all your personal data.', [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Export',
          onPress: async () => {
            try {
              // Gather all user data
              const {data: profile} = await supabase
                .from('profiles')
                .select('id, email, display_name, role, created_at')
                .eq('id', userId)
                .single();

              const {data: company} = await supabase
                .from('companies')
                .select('name, address, email, phone, trade, created_at')
                .eq('id', companyId)
                .single();

              const {data: customers} = await supabase
                .from('customers')
                .select('name, company_name, address_line1, address_line2, city, county, postcode, email, phone, created_at')
                .eq('company_id', companyId);

              const {data: jobs} = await supabase
                .from('jobs')
                .select('title, description, status, scheduled_date, created_at, customer_snapshot')
                .eq('company_id', companyId);

              const {data: documents} = await supabase
                .from('documents')
                .select('type, status, total, created_at')
                .eq('company_id', companyId);

              const {data: siteAddresses} = await supabase
                .from('site_addresses')
                .select('address_line_1, address_line_2, city, post_code, tenant_name, tenant_email, tenant_phone, created_at')
                .eq('company_id', companyId);

              const exportData = {
                exportDate: new Date().toISOString(),
                exportedBy: userId,
                profile,
                company,
                customers: customers || [],
                jobs: (jobs || []).map((j: any) => ({...j, customer_snapshot: undefined})),
                documents: (documents || []).map((d: any) => ({type: d.type, status: d.status, total: d.total, created_at: d.created_at})),
                siteAddresses: siteAddresses || [],
              };

              const json = JSON.stringify(exportData, null, 2);
              const file = new File(Paths.cache, 'gaspilot-data-export.json');
              file.write(json);

              if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(file.uri, {
                  mimeType: 'application/json',
                  dialogTitle: 'GasPilot Data Export',
                });
              } else {
                Alert.alert('Exported', 'Data has been saved to your device.');
              }
            } catch (error: any) {
              Alert.alert('Export Failed', error.message || 'Could not export data.');
            }
          },
        },
      ]);
    } catch (error: any) {
      alertError(error.message, 'export your data');
    }
  };

  const handleSaveDays = async (days: string) => {
    const val = parseInt(days, 10);
    if (isNaN(val) || val < 1 || val > 365) return;
    if (!userProfile?.company_id) return;
    try {
      await supabase
        .from('companies')
        .update({ reminder_days_before: val })
        .eq('id', userProfile.company_id);
    } catch (error: any) {
      Alert.alert('Error', 'Failed to save reminder days: ' + (error?.message || 'unknown error'));
    }
  };

  const handleCalendarSyncToggle = async (enabled: boolean) => {
    setCalendarSyncLoading(true);
    try {
      if (enabled) {
        const granted = await requestCalendarPermission();
        if (!granted) {
          Alert.alert('Permission Required', 'GasPilot needs calendar access to sync your jobs. Please enable it in Settings.');
          setCalendarSyncLoading(false);
          return;
        }
        await setCalendarSyncEnabled(true);
        setCalendarSyncOn(true);
        // Bulk sync all existing jobs
        if (userProfile?.company_id) {
          const {data} = await supabase
            .from('jobs')
            .select('*')
            .eq('company_id', userProfile.company_id)
            .not('scheduled_date', 'is', null);
          if (data) await bulkSyncAllJobs(data);
        }
      } else {
        await clearAllGasPilotEvents();
        await setCalendarSyncEnabled(false);
        setCalendarSyncOn(false);
      }
    } catch (error: any) {
      Alert.alert('Error', 'Failed to toggle calendar sync: ' + (error?.message || 'unknown error'));
    }
    setCalendarSyncLoading(false);
  };

  const handleSwipeClose = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/(app)/dashboard' as any);
  };

  const swipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dx > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dx > 90 && Math.abs(gesture.dy) < 70) {
          handleSwipeClose();
        }
      },
    })
  ).current;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{flex: 1}}
      {...swipeResponder.panHandlers}
    >
      <ProPaywallModal
        visible={showPaywall}
        onDismiss={() => setShowPaywall(false)}
        featureTitle={paywallFeature.title}
        featureDescription={paywallFeature.description}
      />
      <LinearGradient
        colors={isDark ? theme.gradients.appBackground : UI.gradients.appBackground}
        start={{x: 0, y: 0}}
        end={{x: 1, y: 1}}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        style={styles.container}
        contentContainerStyle={{paddingTop: insets.top + 20, paddingBottom: 80}}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Animated.View entering={FadeInDown.delay(40).springify()} style={styles.headerRow}>
          <View>
            <Text style={[styles.screenTitle, {color: theme.text.title}]}>Settings</Text>
            <Text style={[styles.screenSubtitle, {color: theme.text.muted}]}>{isAdmin ? 'Business profile & preferences' : 'Your profile & preferences'}</Text>
          </View>
          {isLoading ? <ActivityIndicator color={UI.brand.primary} /> : <View />}
        </Animated.View>

        {/* --- Profile Card --- */}
        <Animated.View entering={FadeInDown.delay(70).springify()} style={[styles.profileCard, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <LinearGradient colors={isDark ? theme.gradients.primary : UI.gradients.primary} start={{x: 0, y: 0}} end={{x: 1, y: 1}} style={styles.avatarContainer}>
            <Text style={[styles.avatarText, {color: isDark ? '#000' : UI.text.white}]}>{displayName.charAt(0).toUpperCase() || 'U'}</Text>
          </LinearGradient>
          <View style={{flex: 1}}>
            <Text style={[styles.profileName, {color: theme.text.title}]}>{displayName || 'User'}</Text>
            <Text style={[styles.profileRole, {color: theme.text.muted}]}>{userProfile?.role === 'admin' ? 'Administrator' : 'Worker'}</Text>
          </View>
        </Animated.View>

        {/* --- User & Company --- */}
        <SectionHeader title="Details" />
        <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <SettingRow
            icon="person-circle-outline"
            label="User Details"
            value="Name, email, Gas Safe, licence & OFTEC"
            onPress={() => router.push('/(app)/settings/user-details')}
          />
          {isAdmin && (
            <>
              <View style={styles.detailsSpacer} />
              <SettingRow
                icon="business-outline"
                label="Company Details"
                value="Company name, address, telephone & trade"
                onPress={() => router.push('/(app)/settings/company-details')}
              />
            </>
          )}
        </View>

        {/* --- Branding (Admin only) --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Branding" />
            {isPro ? (
              <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
                <View style={styles.logoSection}>
                  <View style={[styles.logoPreview, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}>
                    {isUploading ? <ActivityIndicator size="small" /> : logoUrl ? <Image source={{uri: logoUrl}} style={styles.logoImg} /> : <Ionicons name="image-outline" size={32} color={theme.surface.border} />}
                  </View>
                  <View style={{flex: 1}}>
                    <Text style={[styles.logoLabel, {color: theme.text.title}]}>Company Logo</Text>
                    <Text style={[styles.logoSub, {color: theme.text.muted}]}>Used on invoices and job sheets.</Text>
                    <TouchableOpacity style={[styles.uploadButton, isDark && {backgroundColor: theme.surface.elevated}]} onPress={handleLogoUpload}>
                      <Ionicons name="cloud-upload-outline" size={14} color={isDark ? theme.text.title : '#111111'} />
                      <Text style={[styles.uploadButtonText, {color: isDark ? theme.text.title : '#111111'}]}>Upload New Image</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
                onPress={() => { setPaywallFeature({ title: 'Custom Logo', description: 'Add your company logo to invoices, quotes, and job sheets for a professional look.' }); setShowPaywall(true); }}
                activeOpacity={0.7}
              >
                <View style={styles.logoSection}>
                  <View style={[styles.logoPreview, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}>
                    <Ionicons name="lock-closed" size={24} color={theme.text.muted} />
                  </View>
                  <View style={{flex: 1}}>
                    <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                      <Text style={[styles.logoLabel, {color: theme.text.title}]}>Company Logo</Text>
                      <View style={{backgroundColor: UI.brand.primary, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10}}>
                        <Text style={{color: '#fff', fontSize: 10, fontWeight: '700'}}>PRO</Text>
                      </View>
                    </View>
                    <Text style={[styles.logoSub, {color: theme.text.muted}]}>Upgrade to add your logo to documents.</Text>
                  </View>
                </View>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* --- Team Management (Admin only) --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Team Management" />
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <SettingRow
                icon="people-outline"
                label="Manage Team"
                value={workerCount > 0 ? `${workerCount} worker${workerCount !== 1 ? 's' : ''}` : 'No workers yet'}
                onPress={() => router.push('/(app)/workers' as any)}
              />
            </View>
          </>
        )}

        {/* --- Invoice Defaults (Admin only) --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Invoice Defaults" />
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <InputField
                label="Payment Terms"
                value={invoiceTerms}
                onChange={setInvoiceTerms}
                placeholder="e.g. 14 days"
                icon="time-outline"
              />
              <View style={{height: 16}} />
              <InputField
                label="Notes & Payment Instructions"
                value={invoiceNotes}
                onChange={setInvoiceNotes}
                placeholder={"Bank details, sort code, etc."}
                icon="document-text-outline"
                multiline
                minHeight={100}
              />
            </View>
          </>
        )}

        {/* --- Signature (Admin only) --- */}
        {isAdmin && <SectionHeader title="Digital Signature" />}
        {isAdmin && (
          <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
            <Text style={[styles.hint, {color: theme.text.muted}]}>Used for signing off invoices and job sheets.</Text>

            {savedSignatureBase64 && !showSignaturePad ? (
              <View>
                <View style={styles.signaturePreview}>
                  <Image source={{uri: savedSignatureBase64}} style={{width: '100%', height: 100}} resizeMode="contain" />
                </View>
                <View style={styles.sigActions}>
                  <TouchableOpacity style={[styles.sigBtn, isDark && {backgroundColor: theme.surface.elevated}]} onPress={() => setShowSignaturePad(true)}>
                    <Ionicons name="create-outline" size={16} color={theme.brand.primary} />
                    <Text style={[styles.sigBtnText, {color: theme.brand.primary}]}>Re-draw</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.sigBtn, styles.sigBtnDanger, isDark && {backgroundColor: 'rgba(239,68,68,0.12)'}]} onPress={clearSignature}>
                    <Ionicons name="trash-outline" size={16} color={Colors.danger} />
                    <Text style={[styles.sigBtnText, {color: Colors.danger}]}>Remove</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View>
                <View style={[styles.signaturePadWrapper, isDark && {borderColor: theme.surface.border}]}>
                  <WebView
                    ref={sigWebViewRef}
                    source={{html: sigCanvasHTML}}
                    style={{height: SIG_HEIGHT, backgroundColor: 'transparent'}}
                    scrollEnabled={false}
                    bounces={false}
                    onMessage={handleWebViewMessage}
                  />
                  <View style={styles.sigPadLabel}>
                    <Ionicons name="pencil" size={12} color={theme.surface.border} />
                    <Text style={[styles.sigPadLabelText, {color: theme.surface.border}]}>Sign here</Text>
                  </View>
                </View>
                <View style={styles.sigActions}>
                  <TouchableOpacity style={[styles.sigBtn, isDark && {backgroundColor: theme.surface.elevated}]} onPress={() => sigWebViewRef.current?.injectJavaScript('window.clearCanvas(); true;')}>
                    <Ionicons name="refresh" size={16} color={theme.text.muted} />
                    <Text style={[styles.sigBtnText, {color: theme.text.muted}]}>Reset</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.sigBtn, styles.sigBtnPrimary]} onPress={saveSignature}>
                    <Ionicons name="checkmark" size={16} color={UI.text.white} />
                    <Text style={[styles.sigBtnText, {color: UI.text.white}]}>Save Signature</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        )}

        {isAdmin && (
          <TouchableOpacity style={[styles.saveBtn, isSaving && {opacity: 0.7}]} onPress={handleSaveChanges} disabled={isSaving}>
            <LinearGradient colors={UI.gradients.primary} start={{x: 0, y: 0}} end={{x: 1, y: 1}} style={styles.saveBtnGradient}>
              {isSaving ? <ActivityIndicator color={UI.text.white} /> : <Text style={styles.saveBtnText}>Save Changes</Text>}
            </LinearGradient>
          </TouchableOpacity>
        )}

        {/* --- Worker Signature --- */}
        {!isAdmin && (
          <>
            <SectionHeader title="My Signature" />
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <Text style={[styles.hint, {color: theme.text.muted}]}>Used when signing off jobs and certificates.</Text>

              {workerSignatureBase64 && !showWorkerSignaturePad ? (
                <View>
                  <View style={styles.signaturePreview}>
                    <Image source={{uri: workerSignatureBase64}} style={{width: '100%', height: 100}} resizeMode="contain" />
                  </View>
                  <View style={styles.sigActions}>
                    <TouchableOpacity style={[styles.sigBtn, isDark && {backgroundColor: theme.surface.elevated}]} onPress={() => setShowWorkerSignaturePad(true)}>
                      <Ionicons name="create-outline" size={16} color={theme.brand.primary} />
                      <Text style={[styles.sigBtnText, {color: theme.brand.primary}]}>Re-draw</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.sigBtn, styles.sigBtnDanger, isDark && {backgroundColor: 'rgba(239,68,68,0.12)'}]} onPress={clearWorkerSignature}>
                      <Ionicons name="trash-outline" size={16} color={Colors.danger} />
                      <Text style={[styles.sigBtnText, {color: Colors.danger}]}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <View>
                  <View style={[styles.signaturePadWrapper, isDark && {borderColor: theme.surface.border}]}>
                    <WebView
                      ref={workerSigWebViewRef}
                      source={{html: sigCanvasHTML}}
                      style={{height: SIG_HEIGHT, backgroundColor: 'transparent'}}
                      scrollEnabled={false}
                      bounces={false}
                      onMessage={handleWorkerWebViewMessage}
                    />
                    <View style={styles.sigPadLabel}>
                      <Ionicons name="pencil" size={12} color={theme.surface.border} />
                      <Text style={[styles.sigPadLabelText, {color: theme.surface.border}]}>Sign here</Text>
                    </View>
                  </View>
                  <View style={styles.sigActions}>
                    <TouchableOpacity style={[styles.sigBtn, isDark && {backgroundColor: theme.surface.elevated}]} onPress={() => workerSigWebViewRef.current?.injectJavaScript('window.clearCanvas(); true;')}>
                      <Ionicons name="refresh" size={16} color={theme.text.muted} />
                      <Text style={[styles.sigBtnText, {color: theme.text.muted}]}>Reset</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.sigBtn, styles.sigBtnPrimary, isSavingWorkerSig && {opacity: 0.7}]} onPress={saveWorkerSignature} disabled={isSavingWorkerSig}>
                      {isSavingWorkerSig ? <ActivityIndicator size="small" color={UI.text.white} /> : <Ionicons name="checkmark" size={16} color={UI.text.white} />}
                      <Text style={[styles.sigBtnText, {color: UI.text.white}]}>Save Signature</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </>
        )}

        {/* --- Preferences --- */}
        <SectionHeader title="Preferences" />
        <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <SettingRow
            icon="phone-portrait-outline"
            label="Follow Device Theme"
            value="Match your phone's light/dark setting"
            hasToggle
            toggleValue={preference === 'system'}
            onToggle={(useSystem) => setPreference(useSystem ? 'system' : (isDark ? 'dark' : 'light'))}
          />
          {preference !== 'system' && (
            <>
              <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
              <SettingRow
                icon={isDark ? 'moon' : 'moon-outline'}
                label="Dark Mode"
                value="Monochrome black & white"
                hasToggle
                toggleValue={isDark}
                onToggle={toggleTheme}
              />
            </>
          )}
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="notifications-outline" label="Push Notifications" hasToggle toggleValue={notificationsEnabled} onToggle={setNotificationsEnabled} />
          {isAdmin && (
            <>
              <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
              <SettingRow
                icon="mail-outline"
                label="CC Me on Emails"
                value="Get a copy of every certificate email sent"
                hasToggle
                toggleValue={ccEngineerOnEmails}
                onToggle={(val) => { setCcEngineerOnEmails(val); }}
              />
            </>
          )}
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow
            icon="cloud-offline-outline"
            label="Offline Mode"
            value="Pause cloud updates while enabled"
            hasToggle
            toggleValue={offlineModeEnabled}
            onToggle={(value) => {void setOfflineModeEnabled(value);}}
          />
          {isPro && (
            <>
              <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
              <SettingRow
                icon="calendar-outline"
                label="Sync to iOS Calendar"
                value={calendarSyncLoading ? 'Syncing...' : 'Jobs appear in your Calendar app'}
                hasToggle
                toggleValue={calendarSyncOn}
                onToggle={(value) => {void handleCalendarSyncToggle(value);}}
              />
            </>
          )}
        </View>

        {/* --- LGSR Reminder Settings --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Gas Cert Reminders" />
            {isPro ? (
              <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
                <Text style={[styles.inputLabel, {color: theme.text.body, marginBottom: 4}]}>Renewal Reminders</Text>
                <Text style={{fontSize: 13, color: theme.text.muted, marginBottom: 12}}>
                  Set how many days before expiry customers receive a reminder email.
                </Text>
                <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
                  <Text style={[styles.inputLabel, {color: theme.text.body}]}>Days before expiry</Text>
                  <TextInput
                    style={[{fontSize: 16, fontWeight: '700', color: theme.text.title, textAlign: 'right', minWidth: 50, borderBottomWidth: 1, borderBottomColor: theme.surface.divider, paddingBottom: 2}]}
                    value={reminderDaysInput}
                    onChangeText={setReminderDaysInput}
                    onBlur={() => handleSaveDays(reminderDaysInput)}
                    keyboardType="numeric"
                    placeholder="30"
                    placeholderTextColor={theme.text.muted}
                    maxLength={3}
                  />
                </View>
                <Text style={{fontSize: 12, color: theme.text.muted, marginTop: 10}}>
                  Reminders are sent automatically each day. Toggle per-document from the form or document details.
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}, {padding: 20}]}
                onPress={() => { setPaywallFeature({ title: 'Renewal Reminders', description: 'Automatically email landlords and tenants before their gas certificates expire. Never miss a renewal.' }); setShowPaywall(true); }}
                activeOpacity={0.7}
              >
                <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}>
                  <View style={{width: 40, height: 40, borderRadius: 12, backgroundColor: isDark ? theme.surface.elevated : '#F1F5F9', alignItems: 'center', justifyContent: 'center'}}>
                    <Ionicons name="lock-closed" size={20} color={theme.text.muted} />
                  </View>
                  <View style={{flex: 1}}>
                    <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                      <Text style={{fontSize: 15, fontWeight: '700', color: theme.text.title}}>Gas Cert Reminders</Text>
                      <View style={{backgroundColor: UI.brand.primary, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10}}>
                        <Text style={{color: '#fff', fontSize: 10, fontWeight: '700'}}>PRO</Text>
                      </View>
                    </View>
                    <Text style={{fontSize: 13, color: theme.text.muted, marginTop: 2}}>Auto-email customers before certs expire</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.text.muted} />
                </View>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* --- Subscription (Admin only) --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Subscription" />
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <SettingRow
                icon="diamond-outline"
                label="Manage Subscription"
                value="View plan, upgrade or restore purchases"
                onPress={() => router.push('/(app)/settings/subscription')}
              />
            </View>
          </>
        )}

        {/* --- Integrations (Admin only) --- */}
        {isAdmin && (
          <>
            <SectionHeader title="Integrations" />
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <SettingRow
                icon="link-outline"
                label="Connected apps"
                value="Xero and more"
                onPress={() => router.push('/(app)/settings/integrations' as any)}
              />
            </View>
          </>
        )}

        {/* --- Legal & Privacy --- */}
        <SectionHeader title="Legal & Privacy" />
        <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <SettingRow
            icon="shield-checkmark-outline"
            label="Privacy Policy"
            value="How we handle your data"
            onPress={() => router.push('/(app)/settings/privacy-policy')}
          />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow
            icon="document-text-outline"
            label="Terms of Service"
            onPress={() => router.push('/(app)/settings/terms-of-service')}
          />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow
            icon="download-outline"
            label="Export My Data"
            value="Download all your data (JSON)"
            onPress={handleExportData}
          />
        </View>

        {/* --- Support --- */}
        <SectionHeader title="Support" />
        <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
          <SettingRow
            icon="school-outline"
            label="Replay Tutorial"
            value="Show the walkthrough again"
            onPress={handleReplayTour}
          />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="call-outline" label="Call Support" value="074804561846" onPress={handleCallSupport} />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="mail-outline" label="Email Support" value="blueflameworc@gmail.com" onPress={handleEmailSupport} />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="chatbox-ellipses-outline" label="Suggestions" value="Send ideas and feature requests" onPress={handleSuggestions} />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="log-out-outline" label="Sign Out" isDestructive onPress={handleSignOut} />
          <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
          <SettingRow icon="trash-outline" label="Delete My Account" isDestructive onPress={handleDeleteAccount} />
        </View>

        <Text style={[styles.versionText, {color: theme.text.muted}]}>GasPilot v{appVersion}</Text>
        {__DEV__ && (
          <Text style={[styles.versionText, {color: theme.text.muted, marginTop: -12}]}>
            Build: {Updates.updateId ? Updates.updateId.slice(0, 8) : 'embedded'} | {Updates.channel || 'no-channel'}
          </Text>
        )}
      </ScrollView>

      {/* First-run onboarding */}
      <Onboarding screenKey="settings" tips={SETTINGS_TIPS} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: 'transparent', paddingHorizontal: 16},
  headerRow: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18},
  screenTitle: {fontFamily: 'ClashDisplay-Semibold', fontSize: 30, color: UI.text.title, letterSpacing: -0.5},
  screenSubtitle: {fontSize: 13, color: UI.text.muted, marginTop: 2},

  // Profile Card
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    padding: 16,
    borderRadius: 20,
    marginBottom: 26,
    ...Colors.shadow,
  },
  avatarContainer: {width: 60, height: 60, borderRadius: 30, justifyContent: 'center', alignItems: 'center', marginRight: 16},
  avatarText: {fontSize: 24, fontWeight: '700', color: UI.text.white},
  profileName: {fontSize: 18, fontWeight: '700', color: UI.text.title},
  profileRole: {fontSize: 13, color: UI.text.muted, marginTop: 2},

  sectionHeader: {fontSize: 12, fontWeight: '800', color: UI.text.muted, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10, marginLeft: 4},
  card: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    borderRadius: 16,
    padding: 16,
    marginBottom: 22,
    ...Colors.shadow,
  },
  divider: {height: 1, backgroundColor: 'rgba(148,163,184,0.18)', marginVertical: 12},
  detailsSpacer: {height: 20},

  // Logo
  logoSection: {flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 16},
  logoPreview: {
    width: 70,
    height: 70,
    borderRadius: 12,
    backgroundColor: Platform.OS === 'ios' ? 'rgba(248,250,252,0.75)' : UI.surface.base,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  logoImg: {width: '100%', height: '100%'},
  logoLabel: {fontSize: 15, fontWeight: '700', color: UI.text.title},
  logoSub: {fontSize: 12, color: UI.text.muted, marginBottom: 8},
  uploadButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F3F4F6',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  uploadButtonText: {fontSize: 13, fontWeight: '700'},

  // Inputs
  inputContainer: {gap: 6},
  inputLabel: {fontSize: 12, fontWeight: '700', color: UI.text.body, marginLeft: 4},
  fieldHint: {fontSize: 12, color: UI.text.muted, marginTop: 8, marginLeft: 4},
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Platform.OS === 'ios' ? 'rgba(248,250,252,0.78)' : UI.surface.base,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  input: {flex: 1, paddingVertical: 12, fontSize: 15, color: UI.text.title, fontWeight: '500'},
  textArea: {height: '100%', textAlignVertical: 'top', paddingTop: 12},

  // Settings Row
  row: {flexDirection: 'row', alignItems: 'center', paddingVertical: 4},
  iconBox: {width: 24, height: 24, justifyContent: 'center', alignItems: 'center', marginRight: 12},
  destructiveIconBox: {backgroundColor: 'transparent'},
  rowContent: {flex: 1},
  rowLabel: {fontSize: 15, fontWeight: '600', color: UI.text.title},
  destructiveText: {color: Colors.danger, fontWeight: '600'},
  rowValue: {fontSize: 13, color: UI.text.muted, marginTop: 2},
  reminderRecipientRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
    marginBottom: 14,
  },
  recipientChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    backgroundColor: UI.surface.base,
  },
  recipientChipActive: {
    borderColor: UI.brand.primary,
    backgroundColor: 'rgba(99,102,241,0.12)',
  },
  recipientChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: UI.text.body,
  },
  recipientChipTextActive: {
    color: UI.brand.primary,
  },
  reminderSendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
    borderRadius: 12,
    paddingVertical: 12,
    backgroundColor: UI.brand.primary,
  },
  reminderSendBtnText: {
    color: UI.text.white,
    fontSize: 14,
    fontWeight: '700',
  },

  // Signature Styles
  hint: {fontSize: 12, color: UI.text.muted, fontStyle: 'italic', marginBottom: 12},
  signaturePreview: {borderWidth: 1, borderColor: UI.surface.divider, borderRadius: 12, padding: 8, backgroundColor: '#fefefe', marginBottom: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center'},
  signaturePadWrapper: {borderWidth: 2, borderColor: UI.surface.divider, borderRadius: 12, borderStyle: 'dashed', backgroundColor: '#fefefe', overflow: 'hidden', marginBottom: 8, position: 'relative'},
  sigPadLabel: {position: 'absolute', bottom: 6, right: 10, flexDirection: 'row', alignItems: 'center', gap: 4, opacity: 0.5},
  sigPadLabelText: {fontSize: 11, color: UI.surface.border},
  sigActions: {flexDirection: 'row', gap: 10, justifyContent: 'flex-end'},
  sigBtn: {flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: UI.surface.elevated},
  sigBtnPrimary: {backgroundColor: UI.brand.primary},
  sigBtnDanger: {backgroundColor: '#FEF2F2'},
  sigBtnText: {fontSize: 13, fontWeight: '600', color: UI.brand.primary},

  // Buttons
  saveBtn: {borderRadius: 14, overflow: 'hidden', marginBottom: 24, ...Colors.shadow},
  saveBtnGradient: {paddingVertical: 16, alignItems: 'center'},
  saveBtnText: {color: UI.text.white, fontSize: 16, fontWeight: '700'},
  versionText: {textAlign: 'center', color: UI.text.muted, fontSize: 11, marginBottom: 20},
});