// Connect an AI assistant.
//
// The whole point of this screen is that an engineer never sees a config file.
// The honest version of "connect Claude to GasPilot" is a block of JSON with a
// secret pasted into it, which is fine for a developer and a non-starter for
// someone standing in a boiler cupboard. So: one button makes the key, and the
// next button copies the finished config with the key already in it. Paste
// once, done.
//
// The key is shown exactly once. The server stores only a SHA-256 hash, so
// there is no screen that could show it again — which is worth saying on the
// screen rather than discovering later.

import {Ionicons} from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import {LinearGradient} from 'expo-linear-gradient';
import {router} from 'expo-router';
import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {UI} from '../../../constants/theme';
import {supabase} from '../../../src/config/supabase';
import {useSubscription} from '../../../src/context/SubscriptionContext';
import {useAppTheme} from '../../../src/context/ThemeContext';
import {alertError} from '../../../src/utils/errorAlert';
import {buildMcpConfig, describeKeyUse} from '../../../src/utils/mcpConfig';

interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export default function ConnectAssistantScreen() {
  const {theme, isDark} = useAppTheme();
  const {isPro} = useSubscription();
  const insets = useSafeAreaInsets();

  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  // The raw key, held only in memory and only until this screen is left.
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copied, setCopied] = useState<'key' | 'config' | null>(null);

  const load = useCallback(async () => {
    try {
      const {data, error} = await supabase.functions.invoke('api-keys', {method: 'GET'});
      if (error) throw error;
      setKeys(data?.keys ?? []);
    } catch (e) {
      alertError(e, 'Could not load your connections');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createKey = async () => {
    setCreating(true);
    try {
      const {data, error} = await supabase.functions.invoke('api-keys', {
        body: {name: 'AI assistant'},
      });
      if (error) throw error;
      if (!data?.key) throw new Error(data?.error ?? 'No key was returned.');
      setFreshKey(data.key);
      await load();
    } catch (e) {
      alertError(e, 'Could not create a key');
    } finally {
      setCreating(false);
    }
  };

  const revoke = (record: ApiKeyRecord) => {
    Alert.alert(
      'Disconnect this assistant?',
      `${record.name} will stop being able to reach your GasPilot account immediately. Anything it already created stays.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            try {
              const {error} = await supabase.functions.invoke('api-keys', {
                body: {action: 'revoke', id: record.id},
              });
              if (error) throw error;
              await load();
            } catch (e) {
              alertError(e, 'Could not disconnect');
            }
          },
        },
      ],
    );
  };

  const copy = async (what: 'key' | 'config', value: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(what);
    setTimeout(() => setCopied(null), 2200);
  };

  const active = keys.filter(k => !k.revoked_at);

  return (
    <View style={{flex: 1}}>
      <LinearGradient
        colors={isDark ? theme.gradients.appBackground : UI.gradients.appBackground}
        start={{x: 0, y: 0}}
        end={{x: 1, y: 1}}
        style={StyleSheet.absoluteFill}
      />
      <ScrollView
        contentContainerStyle={{paddingTop: insets.top + 20, paddingBottom: 80, paddingHorizontal: 16}}
        showsVerticalScrollIndicator={false}
      >
        <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 24}}>
          <TouchableOpacity onPress={() => router.back()} style={{padding: 6, marginRight: 8}}>
            <Ionicons name="chevron-back" size={24} color={theme.text.title} />
          </TouchableOpacity>
          <View style={{flex: 1}}>
            <Text style={[styles.title, {color: theme.text.title}]}>Connect an assistant</Text>
            <Text style={[styles.subtitle, {color: theme.text.muted}]}>
              Let an AI raise invoices and book jobs for you
            </Text>
          </View>
        </View>

        {!isPro ? (
          <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
            <View style={styles.row}>
              <Ionicons name="lock-closed" size={20} color={theme.text.muted} />
              <Text style={[styles.cardTitle, {color: theme.text.title}]}>A Pro feature</Text>
            </View>
            <Text style={[styles.body, {color: theme.text.muted}]}>
              Connecting an assistant comes with Pro, alongside invoices and the web app.
            </Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => router.push('/(app)/settings/subscription')}
            >
              <LinearGradient colors={UI.gradients.primary} start={{x: 0, y: 0}} end={{x: 1, y: 1}} style={styles.primaryBtnInner}>
                <Text style={styles.primaryBtnText}>See Pro plans</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* ── What this does, in one short card ── */}
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <Text style={[styles.cardTitle, {color: theme.text.title}]}>What you can ask for</Text>
              {[
                'Invoice Mrs Patel £180 for a boiler service',
                'What have I got on Thursday?',
                'Book a service at 14 Mill Lane, 9am Friday',
              ].map(line => (
                <View key={line} style={styles.exampleRow}>
                  <Ionicons name="chatbubble-ellipses-outline" size={15} color={theme.brand.primary} />
                  <Text style={[styles.exampleText, {color: theme.text.body}]}>{line}</Text>
                </View>
              ))}
              <Text style={[styles.footnote, {color: theme.text.muted}]}>
                It uses your real customers and your own numbering, so anything it
                creates looks exactly like you made it.
              </Text>
            </View>

            {/* ── The key, shown once ── */}
            {freshKey && (
              <View style={[styles.card, styles.freshCard, {borderColor: theme.brand.primary}]}>
                <View style={styles.row}>
                  <Ionicons name="key" size={18} color={theme.brand.primary} />
                  <Text style={[styles.cardTitle, {color: theme.text.title}]}>Your key — copy it now</Text>
                </View>
                <Text style={[styles.body, {color: theme.text.muted}]}>
                  This is the only time it can be shown. GasPilot stores a
                  one-way hash of it, so there is nothing to show again.
                </Text>

                <View style={[styles.keyBox, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}>
                  <Text style={[styles.keyText, {color: theme.text.title}]} selectable>
                    {freshKey}
                  </Text>
                </View>

                <TouchableOpacity style={styles.primaryBtn} onPress={() => copy('key', freshKey)}>
                  <LinearGradient colors={UI.gradients.primary} start={{x: 0, y: 0}} end={{x: 1, y: 1}} style={styles.primaryBtnInner}>
                    <Ionicons name={copied === 'key' ? 'checkmark' : 'copy-outline'} size={16} color={UI.text.white} />
                    <Text style={styles.primaryBtnText}>
                      {copied === 'key' ? 'Copied' : 'Copy key'}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>

                {/* The part that makes this usable by someone who has never
                    seen a config file: the finished block, key included. */}
                <View style={[styles.divider, isDark && {backgroundColor: theme.surface.divider}]} />
                <Text style={[styles.cardTitle, {color: theme.text.title, fontSize: 15}]}>
                  Setting up Claude or Cursor
                </Text>
                <Text style={[styles.body, {color: theme.text.muted}]}>
                  {describeKeyUse()}
                </Text>
                <TouchableOpacity
                  style={[styles.secondaryBtn, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border}]}
                  onPress={() => copy('config', buildMcpConfig(freshKey))}
                >
                  <Ionicons
                    name={copied === 'config' ? 'checkmark' : 'copy-outline'}
                    size={16}
                    color={theme.brand.primary}
                  />
                  <Text style={[styles.secondaryBtnText, {color: theme.brand.primary}]}>
                    {copied === 'config' ? 'Copied' : 'Copy the whole setup block'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={() => setFreshKey(null)} style={{paddingVertical: 12}}>
                  <Text style={[styles.dismiss, {color: theme.text.muted}]}>
                    I have copied it — hide this
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ── Existing connections ── */}
            <View style={[styles.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}>
              <Text style={[styles.cardTitle, {color: theme.text.title}]}>
                Connected assistants{active.length > 0 ? ` (${active.length})` : ''}
              </Text>

              {loading ? (
                <ActivityIndicator color={theme.brand.primary} style={{marginVertical: 20}} />
              ) : active.length === 0 ? (
                <Text style={[styles.body, {color: theme.text.muted}]}>
                  Nothing connected yet.
                </Text>
              ) : (
                active.map(record => (
                  <View key={record.id} style={styles.keyRow}>
                    <View style={{flex: 1}}>
                      <Text style={[styles.keyName, {color: theme.text.title}]}>{record.name}</Text>
                      <Text style={[styles.keyMeta, {color: theme.text.muted}]}>
                        {record.key_prefix}…
                        {record.scopes.includes('write') ? '' : ' · read only'}
                        {' · '}
                        {record.last_used_at
                          ? `last used ${relativeDay(record.last_used_at)}`
                          : 'not used yet'}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => revoke(record)} hitSlop={10}>
                      <Text style={[styles.revoke, {color: UI.brand.danger}]}>Disconnect</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={createKey}
                disabled={creating}
              >
                <LinearGradient colors={UI.gradients.primary} start={{x: 0, y: 0}} end={{x: 1, y: 1}} style={styles.primaryBtnInner}>
                  {creating ? (
                    <ActivityIndicator color={UI.text.white} size="small" />
                  ) : (
                    <>
                      <Ionicons name="add" size={18} color={UI.text.white} />
                      <Text style={styles.primaryBtnText}>
                        {active.length === 0 ? 'Create a key' : 'Create another key'}
                      </Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>

            <Text style={[styles.footnote, {color: theme.text.muted, paddingHorizontal: 4}]}>
              A key can do what you can: see your jobs and customers, raise
              invoices and quotes, and book jobs. It cannot change your
              subscription, your team, or create more keys. Disconnect one at any
              time and it stops working immediately.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** "today", "yesterday", or a date — enough to spot a key still in use. */
function relativeDay(value: string): string {
  const then = new Date(value);
  if (Number.isNaN(then.getTime())) return 'recently';
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;
  return then.toLocaleDateString('en-GB', {day: 'numeric', month: 'short'});
}

const styles = StyleSheet.create({
  title: {fontSize: 26, fontWeight: '800', letterSpacing: -0.4},
  subtitle: {fontSize: 13, marginTop: 2},
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    padding: 18,
    marginBottom: 16,
  },
  freshCard: {borderWidth: 2},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8},
  cardTitle: {fontSize: 16, fontWeight: '700'},
  body: {fontSize: 13.5, lineHeight: 20, marginBottom: 12},
  footnote: {fontSize: 12, lineHeight: 18, marginTop: 4},

  exampleRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 8},
  exampleText: {fontSize: 13.5, flex: 1, fontStyle: 'italic'},

  keyBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    padding: 12,
    marginBottom: 12,
  },
  keyText: {fontSize: 12.5, fontFamily: 'Courier', letterSpacing: 0.2},

  primaryBtn: {borderRadius: 12, overflow: 'hidden', marginTop: 4},
  primaryBtnInner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, paddingVertical: 14,
  },
  primaryBtnText: {color: UI.text.white, fontWeight: '700', fontSize: 15},

  secondaryBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 13, borderRadius: 12, borderWidth: 1,
    borderColor: UI.surface.divider, backgroundColor: '#F8FAFC', marginTop: 4,
  },
  secondaryBtnText: {fontWeight: '700', fontSize: 14},

  divider: {height: 1, backgroundColor: UI.surface.divider, marginVertical: 16},
  dismiss: {fontSize: 13, textAlign: 'center', fontWeight: '600'},

  keyRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, borderTopWidth: 1, borderTopColor: UI.surface.divider,
  },
  keyName: {fontSize: 14.5, fontWeight: '700'},
  keyMeta: {fontSize: 12, marginTop: 2},
  revoke: {fontSize: 13, fontWeight: '700'},
});
