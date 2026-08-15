// ============================================
// FILE: app/(auth)/register.tsx
// Streamlined one-question-per-page signup. Only collects the bare minimum
// to provision an account; business address, phone, Gas Safe number etc.
// are deferred to Settings to keep the flow fast and frictionless.
// ============================================

import {Ionicons} from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {router} from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import React, {useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {FadeInRight, FadeOutLeft} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {GlassIconButton} from '../../components/GlassIconButton';
import {UI} from '../../constants/theme';
import {supabase} from '../../src/config/supabase';
import {useAuth} from '../../src/context/AuthContext';
import {useAppTheme} from '../../src/context/ThemeContext';
import {logMetaRegistration} from '../../src/services/metaAds';

export const PENDING_REGISTRATION_KEY = 'gaspilot_pending_registration';
/** Read by the dashboard on next mount to fire the trial-welcome modal. */
export const SHOW_TRIAL_WELCOME_KEY = '@gaspilot_show_trial_welcome';

const generateInviteCode = () => {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const nums = '23456789';
  let code = '';
  for (let i = 0; i < 3; i++) code += letters.charAt(Math.floor(Math.random() * letters.length));
  code += '-';
  for (let i = 0; i < 3; i++) code += nums.charAt(Math.floor(Math.random() * nums.length));
  return code;
};

// ── Steps ─────────────────────────────────────────────────────────────────
// 1: pick mode (create / join)
// 2: full name
// 3: company name (create) OR invite code (join)
// 4: email
// 5: password
// 6: consent + submit
// ──────────────────────────────────────────────────────────────────────────
const TOTAL_STEPS = 6;

export default function RegisterScreen() {
  const {refreshProfile, setRegistering} = useAuth();
  const {theme, isDark} = useAppTheme();
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [foundCompany, setFoundCompany] = useState<{id: string; name: string} | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  // ── Per-step gating: returns null if OK, else a short reason string ─────
  const validate = (s: number): string | null => {
    if (s === 1) return null; // mode is always set
    if (s === 2 && !fullName.trim()) return 'Enter your name to continue.';
    if (s === 3 && mode === 'create' && !companyName.trim()) return 'Give your company a name.';
    if (s === 3 && mode === 'join' && !inviteCode.trim()) return 'Enter your invite code.';
    if (s === 4 && (!email.trim() || !email.includes('@'))) return 'Enter a valid email.';
    if (s === 5) {
      if (password.length < 8) return 'Password must be at least 8 characters.';
      if (!/[A-Z]/.test(password)) return 'Password needs an uppercase letter.';
      if (!/[0-9]/.test(password)) return 'Password needs a number.';
    }
    return null;
  };

  const checkInviteCode = async (): Promise<boolean> => {
    setLoading(true);
    try {
      const {data, error} = await supabase.rpc('validate_invite_code', {
        p_code: inviteCode.trim().toUpperCase(),
      });
      setLoading(false);
      if (error || !data) {
        Alert.alert('Error', 'Could not check that code. Try again.');
        return false;
      }
      const r = data as {
        error?: string; company_id?: string; company_name?: string;
        worker_seat_limit?: number; worker_count?: number; is_pro?: boolean;
      };
      if (r.error === 'rate_limited') { Alert.alert('Too Many Attempts', 'Wait an hour and try again, or check the code with your admin.'); return false; }
      if (r.error === 'global_rate_limited') { Alert.alert('Service Busy', 'Too many invite checks right now. Try again shortly.'); return false; }
      if (r.error === 'invalid' || !r.company_id) { Alert.alert('Invalid Code', 'No company found with that code.'); return false; }
      if (!r.is_pro) { Alert.alert('Team Not Available', 'That company does not have an active Pro subscription. Ask the admin to upgrade.'); return false; }
      if ((r.worker_count ?? 0) >= (r.worker_seat_limit ?? 0)) { Alert.alert('No Seats Available', 'That company has used all its worker seats.'); return false; }
      setFoundCompany({id: r.company_id, name: r.company_name ?? 'your team'});
      return true;
    } catch {
      setLoading(false);
      Alert.alert('Error', 'Could not check that code.');
      return false;
    }
  };

  const goNext = async () => {
    const err = validate(step);
    if (err) { Alert.alert('Missing Info', err); return; }
    if (step === 3 && mode === 'join') {
      const ok = await checkInviteCode();
      if (!ok) return;
    }
    setStep(step + 1);
  };

  const goBack = () => {
    if (step === 1) { router.back(); return; }
    setStep(step - 1);
  };

  const handleRegister = async () => {
    if (loading) return;
    setLoading(true);
    setRegistering(true);
    try {
      const withTimeout = async <T,>(promise: PromiseLike<T>, ms: number, label: string) =>
        Promise.race([
          Promise.resolve(promise),
          new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
        ]);

      // 1. Create auth user (or recover an orphaned one).
      let userId: string;
      const emailRedirectTo = 'gaspilot://login';
      const {data: authData, error: authError} = await withTimeout(
        supabase.auth.signUp({email: email.trim(), password, options: {emailRedirectTo}}),
        15000, 'signUp'
      );

      if (authError) {
        if (authError.message?.toLowerCase().includes('already registered')) {
          const {data: signInData, error: signInError} = await withTimeout(
            supabase.auth.signInWithPassword({email: email.trim(), password}),
            10000, 'signInWithPassword (recovery)'
          );
          if (signInError) throw new Error('An account with this email already exists. Try logging in.');
          const {data: existing} = await supabase.from('profiles').select('id, company_id').eq('id', signInData.user!.id).maybeSingle();
          if (existing && existing.company_id) throw new Error('An account with this email already exists. Please log in.');
          userId = signInData.user!.id;
        } else throw authError;
      } else {
        if (!authData.user) throw new Error('No user returned from sign up.');
        if ((authData.user.identities ?? []).length === 0) throw new Error('An account with this email already exists. Please log in.');
        userId = authData.user.id;
      }

      // 2. Establish a session — the RPCs need an authed user.
      let currentSession = authData?.session ?? null;
      if (!currentSession) {
        const {data: signInData, error: loginError} = await withTimeout(
          supabase.auth.signInWithPassword({email: email.trim(), password}),
          10000, 'signInWithPassword (session)'
        );
        if (loginError) {
          const errMsg = loginError.message?.toLowerCase() || '';
          if (errMsg.includes('not confirmed') || errMsg.includes('confirm') || errMsg.includes('email_not_confirmed')) {
            // Email confirmation path: stash the pending registration data and
            // resume on first login.
            const pendingData = {
              mode, fullName: fullName.trim(), email: email.trim(),
              ...(mode === 'create'
                ? {companyName: companyName.trim(), trade: 'Gas Engineer', inviteCode: generateInviteCode()}
                : {companyId: foundCompany?.id}),
              consentGivenAt: new Date().toISOString(),
            };
            await SecureStore.setItemAsync(PENDING_REGISTRATION_KEY, JSON.stringify(pendingData));
            setRegistering(false);
            setLoading(false);
            Alert.alert(
              'Confirm your email',
              "We've sent a confirmation link to your email. Check your inbox (and spam folder), confirm, then come back and log in.",
              [{text: 'OK', onPress: () => router.replace('/(auth)/login')}],
            );
            return;
          }
          throw new Error('Account created but could not sign in. Go back and log in with your email and password.');
        }
        currentSession = signInData.session;
      }
      if (!currentSession) {
        const {data: refreshData, error: refreshError} = await withTimeout(supabase.auth.refreshSession(), 10000, 'refreshSession');
        if (refreshError) throw new Error('Could not establish a session. Please try logging in manually.');
        currentSession = refreshData.session ?? null;
      }
      if (!currentSession) throw new Error('Could not establish a session. Please try logging in manually.');

      // 3. Provision company + profile.
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
      const rpcHeaders = {
        'Content-Type': 'application/json',
        'apikey': supabaseAnonKey,
        'Authorization': `Bearer ${currentSession.access_token}`,
      };

      let userRole: 'admin' | 'worker' = 'admin';
      if (mode === 'create') {
        const code = generateInviteCode();
        const resp = await withTimeout(
          fetch(`${supabaseUrl}/rest/v1/rpc/create_company_and_profile`, {
            method: 'POST',
            headers: rpcHeaders,
            body: JSON.stringify({
              p_user_id: userId,
              p_email: email.trim(),
              p_display_name: fullName.trim(),
              p_company_name: companyName.trim(),
              // Deferred — filled in later from Settings.
              p_company_address: '',
              p_company_phone: '',
              p_trade: 'Gas Engineer',
              p_invite_code: code,
              p_role: 'admin',
              p_consent_given_at: new Date().toISOString(),
            }),
          }),
          30000, 'Create company/profile RPC',
        );
        const response = resp as Response;
        const rpcData = await response.json();
        if (response.status !== 200 || !rpcData.company_id) throw new Error('RPC failed: ' + JSON.stringify(rpcData));

        // 7-day in-app Pro trial — see SubscriptionContext.resolveIsPro.
        const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        await supabase.from('profiles').update({trial_ends_at: trialEndsAt}).eq('id', userId);
      } else {
        if (!foundCompany) throw new Error('Company not confirmed');
        const resp = await withTimeout(
          fetch(`${supabaseUrl}/rest/v1/rpc/join_company_and_profile`, {
            method: 'POST',
            headers: rpcHeaders,
            body: JSON.stringify({
              p_user_id: userId,
              p_company_id: foundCompany.id,
              p_email: email.trim(),
              p_display_name: fullName.trim(),
              p_role: 'worker',
              p_consent_given_at: new Date().toISOString(),
            }),
          }),
          30000, 'Join company/profile RPC',
        );
        const response = resp as Response;
        const rpcData = await response.json();
        if (response.status !== 200) throw new Error('Join RPC failed: ' + JSON.stringify(rpcData));
        userRole = 'worker';
      }

      // 4. Flag the trial-welcome modal to fire on the next dashboard mount,
      //    but only for new admins (workers inherit the admin's Pro state).
      if (userRole === 'admin') {
        await AsyncStorage.setItem(SHOW_TRIAL_WELCOME_KEY, '1');
      }

      setRegistering(false);
      await Promise.race([refreshProfile(), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
      logMetaRegistration(userRole === 'worker' ? 'worker_invite' : 'email');
      router.replace('/(app)/dashboard' as any);
    } catch (error: any) {
      const msg = error?.message || 'An unknown error occurred';
      setRegistering(false);
      try { await supabase.auth.signOut(); } catch { /* ignore */ }
      Alert.alert('Registration Failed', msg);
    } finally {
      setLoading(false);
    }
  };

  // ── UI helpers ──────────────────────────────────────────────────────────
  const Question = ({title, hint, children}: {title: string; hint?: string; children: React.ReactNode}) => (
    <Animated.View key={step} entering={FadeInRight.duration(220)} exiting={FadeOutLeft.duration(160)} style={s.questionWrap}>
      <Text style={[s.questionTitle, {color: theme.text.title}]}>{title}</Text>
      {hint ? <Text style={[s.questionHint, {color: theme.text.muted}]}>{hint}</Text> : null}
      <View style={{marginTop: 18}}>{children}</View>
    </Animated.View>
  );

  const inputStyle = [s.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}];
  const isLastStep = step === TOTAL_STEPS;
  const canContinue = !loading && (
    (step === 1) ||
    (step === 2 && fullName.trim().length > 0) ||
    (step === 3 && (mode === 'create' ? companyName.trim().length > 0 : inviteCode.trim().length >= 4)) ||
    (step === 4 && email.trim().includes('@')) ||
    (step === 5 && password.length >= 8) ||
    (step === 6 && acceptedTerms)
  );

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{flex: 1, backgroundColor: theme.surface.base}}>
      {/* Header — back arrow + slim progress bar. No step counter; the bar is enough. */}
      <View style={[s.header, {paddingTop: insets.top + 10}]}>
        <GlassIconButton onPress={goBack} />
        <View style={[s.progressTrack, isDark && {backgroundColor: theme.surface.elevated}]}>
          <View style={[s.progressFill, {width: `${(step / TOTAL_STEPS) * 100}%`, backgroundColor: theme.brand.primary}]} />
        </View>
        <View style={{width: 40}} />
      </View>

      <View style={s.body}>
        {step === 1 && (
          <Question title="Are you starting a new company, or joining one?" hint="You can change later.">
            <TouchableOpacity
              style={[s.choiceCard, mode === 'create' && {borderColor: theme.brand.primary, backgroundColor: theme.brand.primary + '10'}, isDark && {backgroundColor: theme.surface.elevated, borderColor: mode === 'create' ? theme.brand.primary : theme.surface.border}]}
              onPress={() => setMode('create')} activeOpacity={0.8}
            >
              <Ionicons name="briefcase-outline" size={24} color={theme.brand.primary} />
              <View style={{flex: 1}}>
                <Text style={[s.choiceTitle, {color: theme.text.title}]}>Start a new company</Text>
                <Text style={[s.choiceHint, {color: theme.text.muted}]}>I'm the owner / lead engineer</Text>
              </View>
              {mode === 'create' && <Ionicons name="checkmark-circle" size={22} color={theme.brand.primary} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.choiceCard, mode === 'join' && {borderColor: theme.brand.primary, backgroundColor: theme.brand.primary + '10'}, isDark && {backgroundColor: theme.surface.elevated, borderColor: mode === 'join' ? theme.brand.primary : theme.surface.border}]}
              onPress={() => setMode('join')} activeOpacity={0.8}
            >
              <Ionicons name="people-outline" size={24} color={theme.brand.primary} />
              <View style={{flex: 1}}>
                <Text style={[s.choiceTitle, {color: theme.text.title}]}>Join an existing team</Text>
                <Text style={[s.choiceHint, {color: theme.text.muted}]}>I have an invite code from my admin</Text>
              </View>
              {mode === 'join' && <Ionicons name="checkmark-circle" size={22} color={theme.brand.primary} />}
            </TouchableOpacity>
          </Question>
        )}

        {step === 2 && (
          <Question title="What's your name?" hint="We'll use this on certificates and emails.">
            <TextInput style={inputStyle} value={fullName} onChangeText={setFullName} placeholder="John Smith" placeholderTextColor={theme.text.placeholder} autoCapitalize="words" autoFocus returnKeyType="next" onSubmitEditing={goNext} />
          </Question>
        )}

        {step === 3 && mode === 'create' && (
          <Question title="What's your company called?" hint="You can rename it anytime in Settings.">
            <TextInput style={inputStyle} value={companyName} onChangeText={setCompanyName} placeholder="Smith's Heating Ltd" placeholderTextColor={theme.text.placeholder} autoCapitalize="words" autoFocus returnKeyType="next" onSubmitEditing={goNext} />
          </Question>
        )}

        {step === 3 && mode === 'join' && (
          <Question title="Enter your invite code" hint="Format: ABC-123. Ask your admin if you don't have one.">
            <TextInput
              style={[inputStyle, s.codeInput]}
              value={inviteCode}
              onChangeText={setInviteCode}
              placeholder="ABC-123"
              placeholderTextColor={theme.text.placeholder}
              autoCapitalize="characters"
              maxLength={8}
              autoFocus
              returnKeyType="next"
              onSubmitEditing={goNext}
            />
            {foundCompany ? (
              <View style={[s.foundBox, {borderColor: theme.brand.primary + '40', backgroundColor: theme.brand.primary + '10'}]}>
                <Ionicons name="checkmark-circle" size={18} color={theme.brand.primary} />
                <Text style={{color: theme.text.title, fontWeight: '700', flex: 1}}>Joining {foundCompany.name}</Text>
              </View>
            ) : null}
          </Question>
        )}

        {step === 4 && (
          <Question title="What's your email?" hint="We'll send a confirmation link here.">
            <TextInput style={inputStyle} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={theme.text.placeholder} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoFocus returnKeyType="next" onSubmitEditing={goNext} />
          </Question>
        )}

        {step === 5 && (
          <Question title="Choose a password" hint="At least 8 characters with one uppercase letter and one number.">
            <TextInput style={inputStyle} value={password} onChangeText={setPassword} placeholder="••••••••" placeholderTextColor={theme.text.placeholder} secureTextEntry autoFocus returnKeyType="done" onSubmitEditing={goNext} />
          </Question>
        )}

        {step === 6 && (
          <Question title="One last thing" hint="By creating an account you agree to GasPilot's Terms and Privacy Policy.">
            <TouchableOpacity style={s.consentRow} onPress={() => setAcceptedTerms(!acceptedTerms)} activeOpacity={0.7}>
              <View style={[s.checkbox, isDark && {borderColor: theme.surface.border}, acceptedTerms && {backgroundColor: theme.brand.primary, borderColor: theme.brand.primary}]}>
                {acceptedTerms && <Ionicons name="checkmark" size={14} color="#fff" />}
              </View>
              <Text style={[s.consentText, {color: theme.text.muted}]}>
                I agree to the{' '}
                <Text style={[s.consentLink, {color: theme.brand.primary}]} onPress={() => router.push('/(auth)/privacy-policy' as any)}>Privacy Policy</Text>
                {' '}and{' '}
                <Text style={[s.consentLink, {color: theme.brand.primary}]} onPress={() => router.push('/(auth)/terms-of-service' as any)}>Terms of Service</Text>
              </Text>
            </TouchableOpacity>
            <Text style={[s.deferNote, {color: theme.text.muted}]}>
              <Ionicons name="information-circle-outline" size={13} color={theme.text.muted} />
              {'  '}Your Gas Safe number, business address and phone can be added in Settings — no rush.
            </Text>
          </Question>
        )}
      </View>

      {/* CTA pinned to the bottom — feels native, always reachable. */}
      <View style={[s.footer, {paddingBottom: insets.bottom + 16}]}>
        <TouchableOpacity
          style={[s.cta, {backgroundColor: theme.brand.primary}, !canContinue && {opacity: 0.5}]}
          onPress={isLastStep ? handleRegister : goNext}
          disabled={!canContinue}
          activeOpacity={0.85}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Text style={s.ctaText}>{isLastStep ? (mode === 'create' ? 'Create my account' : 'Join team') : 'Continue'}</Text>
              <Ionicons name={isLastStep ? 'checkmark-circle' : 'arrow-forward'} size={20} color="#fff" />
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  header: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 14, gap: 12},
  progressTrack: {flex: 1, height: 5, borderRadius: 3, backgroundColor: '#E5E7EB', overflow: 'hidden'},
  progressFill: {height: '100%', borderRadius: 3},

  body: {flex: 1, paddingHorizontal: 24, paddingTop: 24},
  questionWrap: {width: '100%'},
  questionTitle: {fontSize: 26, fontWeight: '800', letterSpacing: -0.4, lineHeight: 32, marginBottom: 6},
  questionHint: {fontSize: 15, lineHeight: 21, fontWeight: '500'},

  input: {backgroundColor: '#fff', padding: 18, borderRadius: 14, borderWidth: 1, borderColor: '#E5E7EB', fontSize: 18, color: '#0F172A', fontWeight: '500'},
  codeInput: {textAlign: 'center', fontSize: 26, letterSpacing: 4, fontWeight: '800', textTransform: 'uppercase'},

  choiceCard: {flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, backgroundColor: '#fff', borderRadius: 16, borderWidth: 2, borderColor: '#E5E7EB', marginBottom: 12},
  choiceTitle: {fontSize: 16, fontWeight: '800', marginBottom: 2, letterSpacing: -0.2},
  choiceHint: {fontSize: 13, fontWeight: '500'},

  foundBox: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 12, borderWidth: 1, marginTop: 14},

  consentRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 4},
  checkbox: {width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: '#CBD5E1', justifyContent: 'center', alignItems: 'center', marginTop: 2},
  consentText: {flex: 1, fontSize: 14, lineHeight: 21, fontWeight: '500'},
  consentLink: {fontWeight: '700', textDecorationLine: 'underline'},
  deferNote: {fontSize: 13, lineHeight: 19, marginTop: 22, fontWeight: '500'},

  footer: {paddingHorizontal: 24, paddingTop: 12, backgroundColor: 'transparent'},
  cta: {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, paddingHorizontal: 22, borderRadius: 14, ...UI.shadow},
  ctaText: {color: '#fff', fontSize: 16, fontWeight: '800', letterSpacing: -0.2},
});
