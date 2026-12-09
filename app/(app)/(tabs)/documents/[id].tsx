// ============================================
// FILE: app/(app)/documents/[id].tsx
// View/manage a single quote, invoice or gas form
// ============================================

import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {router, useFocusEffect, useLocalSearchParams} from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {Easing, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import EmailRecipientsList from '../../../../components/EmailRecipientsList';
import {GlassIconButton} from '../../../../components/GlassIconButton';
import {stripHtml} from '../../../../components/RichTextLineInput';
import ConfettiBurst from '../../../../components/ConfettiBurst';
import SuccessCheck from '../../../../components/ui/SuccessCheck';
import {hapticLight} from '../../../../components/ui/haptics';
import StatusPill from '../../../../components/ui/StatusPill';
import Copyable from '../../../../components/ui/Copyable';
import {styles} from '../../../../components/documents/DocumentDetailStyles';
import GasFormDetails from '../../../../components/documents/GasFormDetails';
import {Colors, UI} from '../../../../constants/theme';
import {DS, dueDateColor, fmtCurrency, secondaryColors, statusKind, tabular} from '../../../../constants/designSystem';
import {supabase} from '../../../../src/config/supabase';
import {resolveDocumentGrandTotal} from '../../../../src/utils/documentTotals';
import {useAuth} from '../../../../src/context/AuthContext';
import {useOfflineMode} from '../../../../src/context/OfflineContext';
import {useAppTheme} from '../../../../src/context/ThemeContext';
import {generateDocument, generateDocumentBase64, generateDocumentUrl} from '../../../../src/services/DocumentGenerator';
import type {BreakdownReportLockedPayload} from '../../../../src/services/breakdownReportPdfGenerator';
import type {CommissioningLockedPayload} from '../../../../src/services/commissioningPdfGenerator';
import type {CP12LockedPayload} from '../../../../src/services/cp12PdfGenerator';
import {buildDocumentEmailSubject, resolveDocumentPropertyLabel, resolveSiteAddressLabel} from '../../../../src/utils/documentEmailSubject';
import type {DecommissioningLockedPayload} from '../../../../src/services/decommissioningPdfGenerator';
import {duplicateDocument, editDocument, formatDisplayDate} from '../../../../src/services/documentActions';
import {cancelInvoiceOverdueReminder} from '../../../../src/services/notifications';
import {composeOverdueReminder, createQuoteResponseToken, sanitizeRecipients, sendCp12CertificateEmail, sendOverdueInvoiceEmail} from '../../../../src/services/email';
import type {InstallationCertLockedPayload} from '../../../../src/services/installationCertPdfGenerator';
import {
  generateRegisteredPdf,
  generateRegisteredPdfBase64,
  generateRegisteredPdfUrl,
  parseLockedPayload,
} from '../../../../src/services/pdf';
import type {ServiceRecordLockedPayload} from '../../../../src/services/serviceRecordPdfGenerator';
import type {WarningNoticeLockedPayload} from '../../../../src/services/warningNoticePdfGenerator';
import {Document} from '../../../../src/types';
import {alertError} from '../../../../src/utils/errorAlert';
import {splitRecipients} from '../../../../src/utils/emailRecipients';

// Human labels per document kind. Module scope because both the email subject
// and the send path need them.
const DOCUMENT_LABELS: Record<string, string> = {
  cp12: 'Gas Safety Certificate',
  service_record: 'Service Record',
  commissioning: 'Commissioning Certificate',
  decommissioning: 'Decommissioning Certificate',
  warning_notice: 'Warning Notice',
  breakdown_report: 'Breakdown Report',
  installation_cert: 'Installation Certificate',
  invoice: 'Invoice',
  quote: 'Quote',
};


const INVOICE_STATUSES = ['Draft', 'Sent', 'Unpaid', 'Paid', 'Overdue'];
const QUOTE_STATUSES = ['Draft', 'Sent', 'Accepted', 'Declined'];

const STATUS_COLORS: Record<string, {color: string; bg: string}> = {
  Draft: {color: UI.text.muted, bg: UI.surface.elevated},
  Sent: {color: UI.brand.accent, bg: '#eff6ff'},
  Accepted: {color: '#15803d', bg: '#f0fdf4'},
  Declined: {color: UI.brand.danger, bg: '#fef2f2'},
  Unpaid: {color: '#c2410c', bg: '#fff7ed'},
  Paid: {color: '#047857', bg: '#f0fdf4'},
  Overdue: {color: UI.brand.danger, bg: '#fef2f2'},
};

export default function DocumentDetailScreen() {
  const {id} = useLocalSearchParams<{id: string}>();
  const {userProfile} = useAuth();
  const insets = useSafeAreaInsets();
  const {offlineModeEnabled} = useOfflineMode();
  const [doc, setDoc] = useState<Document | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [savingReminder, setSavingReminder] = useState(false);
  const [oneTimeEmails, setOneTimeEmails] = useState<string[]>([]);
  const [hasUnsavedEmails, setHasUnsavedEmails] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailSubject, setEmailSubject] = useState('');
  const [additionalSendEmails, setAdditionalSendEmails] = useState<string[]>([]);
  const [showOverdueModal, setShowOverdueModal] = useState(false);
  const [overdueSubject, setOverdueSubject] = useState('');
  const [overdueRecipients, setOverdueRecipients] = useState<string[]>([]);
  const [sendingOverdue, setSendingOverdue] = useState(false);
  // Per-email tracker: each row is one email Resend handled. Drives the
  // "Sent · Delivered · Opened" tracker pills shown in the header.
  const [emailEvents, setEmailEvents] = useState<{
    recipient: string;
    status: string;
    updated_at: string;
    created_at: string;
  }[]>([]);
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);
  const [defaultSendEmails, setDefaultSendEmails] = useState<string[]>([]);
  const [xeroConnected, setXeroConnected] = useState(false);
  const [syncToXero, setSyncToXero] = useState(false);
  const [confetti, setConfetti] = useState(0);
  const [emailSuccess, setEmailSuccess] = useState(false);
  const {theme, isDark} = useAppTheme();

  useEffect(() => {
    if (id) fetchDocument();
    if (id) fetchEmailStatus();
  }, [id]);

  // Keep the email tracker live while the screen is visible: refetch
  // immediately on focus, then poll every 15s. Stops polling when the user
  // navigates away, so battery isn't burned in the background.
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      fetchEmailStatus();
      const interval = setInterval(() => { fetchEmailStatus(); }, 15_000);
      return () => clearInterval(interval);
    }, [id]),
  );

  useEffect(() => {
    if (doc?.type === 'invoice' && userProfile?.company_id) {
      fetchXeroStatus();
    } else {
      setXeroConnected(false);
    }
  }, [doc?.type, userProfile?.company_id]);

  useEffect(() => {
    const payload = parseLockedPayload(doc?.payment_info);
    const existing = (payload as any)?.oneTimeReminderEmails;
    if (Array.isArray(existing) && existing.length > 0) {
      setOneTimeEmails(existing);
    } else {
      setOneTimeEmails([]);
    }
  }, [doc?.payment_info]);

  const fetchDocument = async () => {
    const {data, error} = await supabase
      .from('documents')
      .select('*')
      .eq('id', id)
      .single();
    if (data) {
      setDoc(data as Document);
      setSyncToXero(!!data.sync_to_xero);
    }
    if (error) Alert.alert('Error', 'Could not load document.');
    setLoading(false);
  };

  const fetchXeroStatus = async () => {
    if (!userProfile?.company_id) return;
    const {data} = await supabase
      .from('xero_connection_status')
      .select('tenant_name')
      .eq('company_id', userProfile.company_id)
      .maybeSingle();
    setXeroConnected(!!data);
  };

  const fetchEmailStatus = async () => {
    if (!id) return;
    const {data} = await supabase
      .from('email_events')
      .select('recipient, status, updated_at, created_at')
      .eq('document_id', id)
      .order('created_at', {ascending: false});
    if (!data || data.length === 0) return;
    setEmailEvents(data as typeof emailEvents);
  };

  const resolveCustomerId = async (currentId: string | null | undefined, name: string) => {
    if (currentId) return currentId;
    if (!name || !userProfile?.company_id) return null;
    try {
      const {data} = await supabase
        .from('customers')
        .select('id')
        .eq('company_id', userProfile.company_id)
        .ilike('name', name)
        .limit(1)
        .maybeSingle();
      return data?.id || null;
    } catch {
      return null;
    }
  };

  const updateSyncToXero = async (value: boolean) => {
    if (!doc) return;
    if (offlineModeEnabled) {
      Alert.alert('Offline Mode', 'Disable Offline Mode to update Xero sync.');
      return;
    }

    setSyncToXero(value);
    const {error} = await supabase
      .from('documents')
      .update({sync_to_xero: value})
      .eq('id', doc.id);

    if (error) {
      setSyncToXero(!value);
      Alert.alert('Error', 'Could not update Xero sync.');
      return;
    }

    setDoc({...doc, sync_to_xero: value});
  };

  const pushInvoiceToXero = async (documentId: string) => {
    if (isInvoice && syncToXero) {
      await supabase.functions.invoke('xero-push-invoice', {
        body: {document_id: documentId},
      });
    }
  };

  const updateStatus = async (newStatus: string) => {
    if (!doc) return;
    if (offlineModeEnabled) {
      Alert.alert('Offline Mode', 'Disable Offline Mode to update status.');
      return;
    }
    setUpdating(true);
    const {error} = await supabase
      .from('documents')
      .update({status: newStatus})
      .eq('id', doc.id);
    if (!error) {
      setDoc({...doc, status: newStatus as any});

      // Clear the local overdue reminder once the invoice is settled.
      if (isInvoice && newStatus === 'Paid') {
        void cancelInvoiceOverdueReminder(doc.id);
      }

      if (isInvoice && syncToXero && doc.status === 'Draft' && newStatus !== 'Draft') {
        void pushInvoiceToXero(doc.id).catch(() => {
          // Best effort only.
        });
      }
    }
    else Alert.alert('Error', 'Could not update status.');
    setUpdating(false);
  };

  // ─── Build doc data for PDF generation ──────────────────────

  const buildDocData = () => {
    if (!doc) return null;
    const regenType: 'invoice' | 'quote' =
      doc.type === 'invoice' ? 'invoice' : 'quote';
    return {
      type: regenType,
      number: doc.number,
      reference: doc.reference,
      date: new Date(doc.date).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}),
      expiryDate: doc.expiry_date || '',
      status: doc.status,
      customerName: doc.customer_snapshot?.name || '',
      customerCompany: doc.customer_snapshot?.company_name,
      customerAddress1: doc.customer_snapshot?.address_line_1 || '',
      customerAddress2: doc.customer_snapshot?.address_line_2 || undefined,
      customerCity: doc.customer_snapshot?.city || '',
      customerPostcode: doc.customer_snapshot?.postal_code || '',
      customerEmail: doc.customer_snapshot?.email || undefined,
      customerPhone: doc.customer_snapshot?.phone || undefined,
      jobAddress1: doc.job_address?.address_line_1 || doc.customer_snapshot?.address_line_1 || '',
      jobAddress2: doc.job_address?.address_line_2 || doc.customer_snapshot?.address_line_2 || undefined,
      jobCity: doc.job_address?.city || doc.customer_snapshot?.city || '',
      jobPostcode: doc.job_address?.postcode || doc.customer_snapshot?.postal_code || '',
      items: doc.items || [],
      discountPercent: doc.discount_percent || 0,
      partialPayment: 0,
      notes: doc.notes,
      paymentInfo: doc.payment_info,
    };
  };


  // ─── Share PDF ──────────────────────────────────────────────

  const handleShare = async () => {
    if (!doc || !userProfile?.company_id) return;
    setSharing(true);
    try {
      const payload = parseLockedPayload(doc.payment_info);
      if (payload) {
        await generateRegisteredPdf(payload, 'share', userProfile.company_id, doc.reference);
      } else {
        const docData = buildDocData();
        if (docData) await generateDocument(docData, userProfile.company_id, 'share');
      }

      if (isInvoice && syncToXero) {
        void pushInvoiceToXero(doc.id).catch(() => {
          // Best effort only.
        });
      }
    } catch (e: any) {
      alertError(e.message, 'share the PDF');
    }
    setSharing(false);
  };

  const handleViewCertificate = async () => {
    if (!doc || !userProfile?.company_id) return;
    setViewing(true);
    try {
      const payload = parseLockedPayload(doc.payment_info);
      if (!payload) throw new Error('No gas form payload found');
      const pdfUrl = await generateRegisteredPdfUrl(payload, userProfile.company_id, doc.reference || '');
      await WebBrowser.openBrowserAsync(pdfUrl);
    } catch (e: any) {
      alertError(e.message, 'open the document');
    }
    setViewing(false);
  };

  const handleViewDocument = async () => {
    if (!doc || !userProfile?.company_id) return;
    const docData = buildDocData();
    if (!docData) return;
    setViewing(true);
    try {
      const pdfUrl = await generateDocumentUrl(docData, userProfile.company_id);
      await WebBrowser.openBrowserAsync(pdfUrl);
    } catch (e: any) {
      alertError(e.message, 'open the document');
    }
    setViewing(false);
  };

  const handleReminderToggle = async (enabled: boolean) => {
    if (!doc) return;
    if (offlineModeEnabled) {
      Alert.alert('Offline Mode', 'Disable Offline Mode to update renewal reminders.');
      return;
    }

    const payload = parseLockedPayload(doc.payment_info);
    if (!payload || (payload.kind !== 'cp12' && payload.kind !== 'service_record')) {
      Alert.alert('Unavailable', 'Renewal reminders are only available for gas certificates and service records.');
      return;
    }

    setSavingReminder(true);
    try {
      const nextPayload = {
        ...payload,
        pdfData: {
          ...(payload as any).pdfData,
          renewalReminderEnabled: enabled,
        },
      };

      const {error} = await supabase
        .from('documents')
        .update({payment_info: JSON.stringify(nextPayload)})
        .eq('id', doc.id);

      if (error) throw error;

      setDoc({
        ...doc,
        payment_info: JSON.stringify(nextPayload),
      });
    } catch (error: any) {
      Alert.alert('Reminder Error', error?.message || 'Could not update renewal reminder.');
    } finally {
      setSavingReminder(false);
    }
  };

  /**
   * Write the document's extra recipients.
   *
   * Stored as oneTimeReminderEmails, the field the form flows already use, so
   * nothing has to be migrated — but it is now one list serving both jobs:
   * who else gets the document when it is sent, and who else gets the renewal
   * reminder. Those were two separate asks on two screens, and the send one
   * started empty every time.
   *
   * Returns whether it was written, so the caller can decide whether to
   * complain. A failure while sending an email is not worth an alert: the
   * email still went, and the address can be typed again.
   */
  const persistExtraEmails = async (emails: string[]): Promise<boolean> => {
    if (!doc) return false;
    const currentPayload = parseLockedPayload(doc.payment_info) as Record<string, unknown> | null;
    if (!currentPayload) return false;

    const next = sanitizeRecipients(emails);
    const existing = Array.isArray(currentPayload.oneTimeReminderEmails)
      ? (currentPayload.oneTimeReminderEmails as string[])
      : [];
    // Nothing to do is the common case when sending, so do not write.
    if (next.length === existing.length && next.every(e => existing.includes(e))) {
      return true;
    }

    const updated = next.length > 0
      ? {...currentPayload, oneTimeReminderEmails: next}
      : (() => {const p = {...currentPayload}; delete p.oneTimeReminderEmails; return p;})();

    const {error} = await supabase
      .from('documents')
      .update({payment_info: JSON.stringify(updated)})
      .eq('id', doc.id);

    if (error) return false;
    setDoc({...doc, payment_info: JSON.stringify(updated)});
    setOneTimeEmails(next);
    return true;
  };

  const handleSaveOneTimeEmails = async () => {
    const saved = await persistExtraEmails(oneTimeEmails);
    if (saved) setHasUnsavedEmails(false);
    else Alert.alert('Error', 'Could not save emails.');
  };

  const openSendEmailModal = () => {
    if (!doc) return;
    const payload = parseLockedPayload(doc.payment_info);

    // For CP12, include landlord + tenant emails; for all others, use customer snapshot
    const cp12P = payload?.kind === 'cp12' ? payload as CP12LockedPayload : null;

    // Two lists, kept apart on purpose.
    //
    // The document's own addresses — landlord, tenant, customer — are the
    // defaults. The extra addresses saved against this document are the
    // additional ones, and they are seeded here rather than asked for again:
    // they were previously folded into the defaults and then the additional
    // list was reset to empty two lines later, so the modal asked for extra
    // recipients every time while the ones already saved sat on the screen
    // behind it.
    const ownAddresses = cp12P
      ? [cp12P.pdfData.landlordEmail || '', cp12P.pdfData.tenantEmail || '', doc.customer_snapshot?.email || '']
      : [doc.customer_snapshot?.email || ''];

    const saved = additionalSendEmails.length > 0 ? additionalSendEmails : oneTimeEmails;
    const {defaults, extras} = splitRecipients(ownAddresses, saved);
    const recipients = [...defaults, ...extras];
    if (!recipients.length) {
      Alert.alert('No Email Found', 'No valid email found for this document. Add a customer email first.');
      return;
    }

    // Lead with the property for every document, not just CP12. The other six
    // gas forms used to go out as "REF-0003 - Mr Landlord", which tells a
    // landlord with several properties nothing about which one it concerns.
    const isAccountingDoc = doc.type === 'invoice' || doc.type === 'quote';
    const formLabel = cp12P
      ? 'Landlord Gas Safety Record'
      : DOCUMENT_LABELS[payload?.kind || doc.type] || 'Service Record';
    const defaultSubject = buildDocumentEmailSubject({
      formLabel,
      reference: doc.reference || `#${String(doc.number).padStart(4, '0')}`,
      // CP12 carries the property on its locked payload; others resolve it
      // from the document's job address.
      // Any gas form's payload, not just CP12's. Gas forms never write the
      // row's job_address, so falling through to the snapshot named the
      // landlord's address as the place the work happened.
      siteAddress: resolveDocumentPropertyLabel(payload as any, doc as any),
      customerName: doc.customer_snapshot?.name || '',
      includeReference: isAccountingDoc,
    });
    setEmailSubject(defaultSubject.trim());
    setDefaultSendEmails(defaults);
    setAdditionalSendEmails(extras);
    setShowEmailModal(true);
  };

  const handleSendEmail = async () => {
    if (!doc || !userProfile?.company_id) return;
    if (offlineModeEnabled) {
      Alert.alert('Offline Mode', 'Disable Offline Mode to send emails.');
      return;
    }

    const payload = parseLockedPayload(doc.payment_info);
    const cp12P = payload?.kind === 'cp12' ? payload as CP12LockedPayload : null;

    const recipients = sanitizeRecipients([...defaultSendEmails, ...additionalSendEmails]);
    if (!recipients.length) {
      Alert.alert('No Email Found', 'No valid email found for this document.');
      return;
    }

    // Remember an address added here, so the next send and next year's
    // reminder both already know about it. One list per document, not one per
    // screen that happens to need it.
    void persistExtraEmails(additionalSendEmails);

    setSendingEmail(true);
    try {
      let pdfBase64: string;
      if (payload) {
        // Gas forms - use locked payload registry
        pdfBase64 = await generateRegisteredPdfBase64(payload, userProfile.company_id);
      } else {
        // Invoices/Quotes - use DocumentGenerator
        const docData = buildDocData();
        if (!docData) throw new Error('Could not build document data');
        pdfBase64 = await generateDocumentBase64(docData, userProfile.company_id);
      }

      const formLabel = payload
        ? (DOCUMENT_LABELS[payload.kind] || doc.type)
        : (DOCUMENT_LABELS[doc.type] || doc.type);

      await sendCp12CertificateEmail({
        to: recipients,
        certRef: doc.reference || cp12P?.pdfData.certRef || `#${String(doc.number).padStart(4, '0')}`,
        propertyAddress: (lockedPayload as any)?.pdfData?.propertyAddress
          || doc.customer_snapshot?.address || '',
        inspectionDate: cp12P?.pdfData.inspectionDate || formatDisplayDate(doc.date),
        nextDueDate: cp12P?.pdfData.nextDueDate || (doc.expiry_date ? formatDisplayDate(doc.expiry_date) : ''),
        landlordName: cp12P?.pdfData.landlordName || doc.customer_snapshot?.name || '',
        tenantName: cp12P?.pdfData.tenantName || '',
        pdfBase64,
        subjectOverride: emailSubject,
        formLabel,
        documentId: doc.id,
        quoteResponseUrl: doc.type === 'quote' ? await createQuoteResponseToken(doc.id).catch(() => undefined) : undefined,
      });

      if (isInvoice && syncToXero) {
        void pushInvoiceToXero(doc.id).catch(() => {
          // Best effort only.
        });
      }

      // Success: play a 400ms checkmark over the modal, then dismiss into
      // the updated delivery tracker (SuccessCheck fires the success haptic).
      setEmailSuccess(true);
    } catch (e: any) {
      alertError(e.message, 'send that email');
    }
    setSendingEmail(false);
  };

  // ─── Delete ─────────────────────────────────────────────────

  const handleDelete = () => {
    if (!doc) return;
    if (offlineModeEnabled) {
      Alert.alert('Offline Mode', 'Disable Offline Mode to delete documents.');
      return;
    }
    const payload = parseLockedPayload(doc.payment_info);
    const isCp12 = payload?.kind === 'cp12' || (doc.type as string) === 'cp12' || doc.reference?.startsWith('CP12-');
    const isSRDoc = payload?.kind === 'service_record' || (doc.type as string) === 'service_record' || doc.reference?.startsWith('SR-');
    const isCommissioningDoc = payload?.kind === 'commissioning' || (doc.type as string) === 'commissioning';
    const isDecommissioningDoc = payload?.kind === 'decommissioning' || (doc.type as string) === 'decommissioning';
    const isGasDoc = !!payload || isCp12 || isSRDoc || isCommissioningDoc || isDecommissioningDoc;
    const label = isCp12
      ? 'Landlord Gas Safety Record'
      : isSRDoc
        ? 'Service Record'
        : isCommissioningDoc
          ? 'Commissioning Certificate'
          : isDecommissioningDoc
            ? 'Decommissioning Certificate'
            : isGasDoc
              ? 'Gas Form'
              : doc.type === 'invoice'
                ? 'Invoice'
                : 'Quote';
    Alert.alert(
      `Delete ${label}`,
      'This cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const {error} = await supabase.from('documents').delete().eq('id', doc.id);
            if (!error) {
              void cancelInvoiceOverdueReminder(doc.id);
              router.back();
            }
            else Alert.alert('Error', 'Could not delete.');
          },
        },
      ]
    );
  };

  const handleDuplicate = async (payload: any) => {
    if (!doc) return;
    setDuplicating(true);
    try {
      await duplicateDocument(doc, payload, resolveCustomerId);
    } finally {
      setDuplicating(false);
    }
  };

  const handleEdit = async (payload: any) => {
    if (!doc) return;
    setDuplicating(true);
    try {
      await editDocument(doc, payload, resolveCustomerId);
    } finally {
      setDuplicating(false);
    }
  };

  const handleOverflowEdit = () => {
    setShowOverflowMenu(false);
    if (!doc) return;
    const payload = parseLockedPayload(doc.payment_info);
    if (payload) {
      handleEdit(payload);
    } else {
      const route = doc.type === 'invoice' ? '/(app)/invoice' : '/(app)/quote';
      router.push({pathname: route as any, params: {editId: doc.id}});
    }
  };

  const handleOverflowDuplicate = () => {
    setShowOverflowMenu(false);
    if (!doc) return;
    const payload = parseLockedPayload(doc.payment_info);
    if (payload) {
      handleDuplicate(payload);
    }
  };

  // ─── Render ─────────────────────────────────────────────────

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={Colors.primary} /></View>;
  if (!doc) return <View style={styles.center}><Text>Document not found.</Text></View>;

  const lockedPayload = parseLockedPayload(doc.payment_info);
  const safeEngineer = {
    name: (lockedPayload as any)?.engineer?.name || userProfile?.display_name || 'Not specified',
    gasSafeNumber: (lockedPayload as any)?.engineer?.gasSafeNumber || '',
  };
  const cp12Payload = lockedPayload?.kind === 'cp12'
    ? {
      ...(lockedPayload as CP12LockedPayload),
      engineer: safeEngineer,
      pdfData: {
        ...(lockedPayload as any).pdfData,
        propertyAddress: (lockedPayload as any).pdfData?.propertyAddress || doc.customer_snapshot?.address || '',
        landlordName: (lockedPayload as any).pdfData?.landlordName || doc.customer_snapshot?.name || '',
        tenantName: (lockedPayload as any).pdfData?.tenantName || '',
        inspectionDate: (lockedPayload as any).pdfData?.inspectionDate || formatDisplayDate(doc.date),
        nextDueDate: (lockedPayload as any).pdfData?.nextDueDate || formatDisplayDate(doc.expiry_date),
        appliances: Array.isArray((lockedPayload as any).pdfData?.appliances) ? (lockedPayload as any).pdfData.appliances : [],
      },
    } as CP12LockedPayload
    : null;
  const srPayload = lockedPayload?.kind === 'service_record'
    ? {
      ...(lockedPayload as ServiceRecordLockedPayload),
      engineer: safeEngineer,
      pdfData: {
        ...(lockedPayload as any).pdfData,
        customerName: (lockedPayload as any).pdfData?.customerName || doc.customer_snapshot?.name || '',
        propertyAddress: (lockedPayload as any).pdfData?.propertyAddress || doc.customer_snapshot?.address || '',
        serviceDate: (lockedPayload as any).pdfData?.serviceDate || formatDisplayDate(doc.date),
        nextInspectionDate: (lockedPayload as any).pdfData?.nextInspectionDate || formatDisplayDate(doc.expiry_date),
        appliances: Array.isArray((lockedPayload as any).pdfData?.appliances) ? (lockedPayload as any).pdfData.appliances : [],
      },
    } as ServiceRecordLockedPayload
    : null;
  const savedEmails = [
    cp12Payload?.pdfData?.landlordEmail,
    cp12Payload?.pdfData?.tenantEmail,
    srPayload?.pdfData?.customerEmail,
  ].filter(Boolean) as string[];
  const commissioningPayload = lockedPayload?.kind === 'commissioning'
    ? {
      ...(lockedPayload as CommissioningLockedPayload),
      engineer: safeEngineer,
      pdfData: {
        ...(lockedPayload as any).pdfData,
        customerName: (lockedPayload as any).pdfData?.customerName || doc.customer_snapshot?.name || '',
        propertyAddress: (lockedPayload as any).pdfData?.propertyAddress || doc.customer_snapshot?.address || '',
        commissioningDate: (lockedPayload as any).pdfData?.commissioningDate || formatDisplayDate(doc.date),
        nextServiceDate: (lockedPayload as any).pdfData?.nextServiceDate || formatDisplayDate(doc.expiry_date),
        finalInfo: (lockedPayload as any).pdfData?.finalInfo || {commissioningOutcome: '', additionalWorkRequired: ''},
        appliances: Array.isArray((lockedPayload as any).pdfData?.appliances) ? (lockedPayload as any).pdfData.appliances : [],
      },
    } as CommissioningLockedPayload
    : null;
  const decommissioningPayload = lockedPayload?.kind === 'decommissioning' ? lockedPayload as DecommissioningLockedPayload : null;
  const warningNoticePayload = lockedPayload?.kind === 'warning_notice'
    ? {
      ...(lockedPayload as WarningNoticeLockedPayload),
      engineer: safeEngineer,
      pdfData: {
        ...(lockedPayload as any).pdfData,
        customerName: (lockedPayload as any).pdfData?.customerName || doc.customer_snapshot?.name || '',
        propertyAddress: (lockedPayload as any).pdfData?.propertyAddress || doc.customer_snapshot?.address || '',
        issueDate: (lockedPayload as any).pdfData?.issueDate || formatDisplayDate(doc.date),
        finalInfo: (lockedPayload as any).pdfData?.finalInfo || {engineerOpinion: '', furtherActionRequired: ''},
        appliances: Array.isArray((lockedPayload as any).pdfData?.appliances) ? (lockedPayload as any).pdfData.appliances : [],
      },
    } as WarningNoticeLockedPayload
    : null;
  const breakdownPayload = lockedPayload?.kind === 'breakdown_report' ? lockedPayload as BreakdownReportLockedPayload : null;
  const installationPayload = lockedPayload?.kind === 'installation_cert' ? lockedPayload as InstallationCertLockedPayload : null;
  const isCp12 = lockedPayload?.kind === 'cp12' || (doc.type as string) === 'cp12' || doc.reference?.startsWith('CP12-');
  const isSR = lockedPayload?.kind === 'service_record' || (doc.type as string) === 'service_record' || doc.reference?.startsWith('SR-');
  const isCommissioning = lockedPayload?.kind === 'commissioning' || (doc.type as string) === 'commissioning';
  const isDecommissioning = lockedPayload?.kind === 'decommissioning' || (doc.type as string) === 'decommissioning';
  const isWarningNotice = lockedPayload?.kind === 'warning_notice' || (doc.type as string) === 'warning_notice';
  const isBreakdown = lockedPayload?.kind === 'breakdown_report' || (doc.type as string) === 'breakdown_report';
  const isInstallation = lockedPayload?.kind === 'installation_cert' || (doc.type as string) === 'installation_cert';
  const isGasForm = !!lockedPayload || isCp12 || isSR || isCommissioning || isDecommissioning || isWarningNotice || isBreakdown || isInstallation;
  const isInvoice = doc.type === 'invoice' && !isGasForm;
  const statuses = isInvoice ? INVOICE_STATUSES : QUOTE_STATUSES;
  const statusStyle = STATUS_COLORS[doc.status] || STATUS_COLORS.Draft;

  // Document type config
  const typeConfig = isCp12
    ? {label: 'GAS CERTIFICATE', icon: 'shield-checkmark-outline' as const, color: UI.brand.primary, bg: UI.surface.base, gradient: UI.gradients.cp12}
    : isSR
      ? {label: 'SERVICE RECORD', icon: 'construct-outline' as const, color: '#059669', bg: '#ecfdf5', gradient: ['#059669', '#10b981'] as [string, string]}
      : isCommissioning
        ? {label: 'COMMISSIONING', icon: 'checkmark-circle-outline' as const, color: '#7C3AED', bg: '#F5F3FF', gradient: ['#7C3AED', '#A78BFA'] as [string, string]}
        : isDecommissioning
          ? {label: 'DECOMMISSIONING', icon: 'close-circle-outline' as const, color: '#64748B', bg: '#F8FAFC', gradient: ['#64748B', '#94A3B8'] as [string, string]}
          : isWarningNotice
            ? {label: 'WARNING NOTICE', icon: 'warning-outline' as const, color: '#DC2626', bg: '#FEF2F2', gradient: ['#DC2626', '#EF4444'] as [string, string]}
            : isBreakdown
              ? {label: 'BREAKDOWN REPORT', icon: 'build-outline' as const, color: '#D97706', bg: '#FFF7ED', gradient: ['#D97706', '#F59E0B'] as [string, string]}
              : isInstallation
                ? {label: 'INSTALLATION', icon: 'home-outline' as const, color: '#0284C7', bg: '#F0F9FF', gradient: ['#0284C7', '#38BDF8'] as [string, string]}
                : isInvoice
                  ? {label: 'INVOICE', icon: 'receipt-outline' as const, color: '#C2410C', bg: '#FFF7ED', gradient: UI.gradients.amberLight}
                  : {label: 'QUOTE', icon: 'document-text-outline' as const, color: UI.brand.primary, bg: UI.surface.primaryLight, gradient: UI.gradients.primary};

  const isBusy = sharing || updating || duplicating || viewing || sendingEmail;

  // ── Overdue invoice reminder ──
  const daysOverdue = (() => {
    if (!isInvoice || !doc.expiry_date) return 0;
    const due = new Date(doc.expiry_date).getTime();
    if (Number.isNaN(due)) return 0;
    return Math.floor((Date.now() - due) / 86400000);
  })();
  const isOverdue = isInvoice && doc.status !== 'Paid' && daysOverdue > 0;

  const overduePreview = composeOverdueReminder({
    customerName: doc.customer_snapshot?.name || '',
    invoiceRef: doc.reference || `#${String(doc.number).padStart(4, '0')}`,
    amountDue: fmtCurrency(resolveDocumentGrandTotal(doc as any)),
    dueDate: doc.expiry_date ? formatDisplayDate(doc.expiry_date) : '',
    daysOverdue,
  });

  const openOverdueModal = () => {
    setOverdueSubject(overduePreview.subject);
    setOverdueRecipients(doc.customer_snapshot?.email ? [doc.customer_snapshot.email] : []);
    setShowOverdueModal(true);
  };

  const handleSendOverdue = async () => {
    if (!userProfile?.company_id) return;
    const recipients = sanitizeRecipients(overdueRecipients);
    if (recipients.length === 0) {
      Alert.alert('No recipient', 'Add at least one valid email address.');
      return;
    }
    setSendingOverdue(true);
    try {
      const docData = buildDocData();
      if (!docData) throw new Error('Could not build invoice data.');
      const pdfBase64 = await generateDocumentBase64(docData, userProfile.company_id);
      await sendOverdueInvoiceEmail({
        to: recipients,
        subjectOverride: overdueSubject,
        input: {
          customerName: doc.customer_snapshot?.name || '',
          invoiceRef: doc.reference || `#${String(doc.number).padStart(4, '0')}`,
          amountDue: fmtCurrency(resolveDocumentGrandTotal(doc as any)),
          dueDate: doc.expiry_date ? formatDisplayDate(doc.expiry_date) : '',
          daysOverdue,
        },
        pdfBase64,
        documentId: doc.id,
      });
      // Reflect the chase in the invoice status.
      if (doc.status !== 'Overdue') await updateStatus('Overdue');
      setShowOverdueModal(false);
      Alert.alert('Reminder sent', `Overdue reminder emailed to ${recipients.join(', ')}.`);
    } catch (e: any) {
      alertError(e.message, 'send the overdue reminder');
    } finally {
      setSendingOverdue(false);
    }
  };

  return (
    <>
    <ScrollView automaticallyAdjustKeyboardInsets style={[styles.container, isDark && {backgroundColor: theme.surface.base}]} contentContainerStyle={{paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40}}>
      {/* Top nav row */}
      <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12}}>
        <GlassIconButton onPress={() => router.replace('/(app)/documents' as any)} />
        <GlassIconButton icon="ellipsis-vertical" onPress={() => setShowOverflowMenu(true)} />
      </View>

      {/* Header Card */}
      <Animated.View entering={FadeInDown.delay(50).springify()}>
        <View style={[styles.headerCard, isDark && {backgroundColor: theme.surface.card, shadowColor: 'transparent'}]}>
          <View style={styles.headerTop}>
            {/* Everything-blue type icon (one accent, consistent app-wide). */}
            <View style={[styles.typeIcon, {backgroundColor: 'rgba(37,99,235,0.10)'}]}>
              <Ionicons name={typeConfig.icon} size={28} color={DS.accent} />
            </View>
            <View style={{flex: 1}}>
              <Text style={[styles.docType, isDark && {color: theme.text.muted}]}>{typeConfig.label}</Text>
              <Text style={[styles.docNumber, isDark && {color: theme.text.title}]}>
                {isCp12
                  ? doc.reference || `CP12-${String(doc.number).padStart(4, '0')}`
                  : isSR
                    ? doc.reference || `SR-${String(doc.number).padStart(4, '0')}`
                    : isGasForm
                      ? doc.reference || `REF-${String(doc.number).padStart(4, '0')}`
                      : `#${String(doc.number).padStart(4, '0')}`}
              </Text>
            </View>
            <StatusPill
              label={isGasForm ? 'Issued' : doc.status}
              kind={isGasForm ? 'success' : statusKind(doc.status)}
            />
          </View>

          {/* Live email delivery tracker — per-recipient timeline with a
              pulsing "Live" indicator. Auto-refreshes every 15s while the
              screen is focused; manual refetch also fires on focus. */}
          {emailEvents.length > 0 ? (
            <EmailTracker events={emailEvents} isDark={isDark} theme={theme} />
          ) : null}

          <View style={styles.headerMeta}>
            <View style={styles.metaItem}>
              <Ionicons name="calendar-outline" size={14} color={isDark ? theme.text.muted : Colors.textLight} />
              <Text style={[styles.metaText, isDark && {color: theme.text.muted}]}>
                {formatDisplayDate(doc.date)}
              </Text>
            </View>
            {doc.expiry_date ? (() => {
              // Neutral by default; amber only within 30 days, red once overdue.
              const dueDefault = isDark ? theme.text.muted : Colors.textLight;
              const dueCol = dueDateColor(doc.expiry_date, dueDefault);
              const isWarn = dueCol !== dueDefault;
              return (
                <View style={styles.metaItem}>
                  <Ionicons name="time-outline" size={14} color={isWarn ? dueCol : dueDefault} />
                  <Text style={[styles.metaText, {color: dueCol}, isWarn && {fontWeight: '600'}]}>
                    {isCp12 ? 'Next due' : isSR ? 'Next inspection' : isCommissioning || isInstallation ? 'Next service' : isInvoice ? 'Due' : 'Valid until'}: {formatDisplayDate(doc.expiry_date)}
                  </Text>
                </View>
              );
            })() : null}
            {doc.reference && !isGasForm ? (
              <Copyable value={doc.reference}>
                <View style={styles.metaItem}>
                  <Ionicons name="bookmark-outline" size={14} color={isDark ? theme.text.muted : Colors.textLight} />
                  <Text style={[styles.metaText, tabular, isDark && {color: theme.text.muted}]}>Ref: {doc.reference}</Text>
                </View>
              </Copyable>
            ) : null}
          </View>
        </View>
      </Animated.View>

      {/* Gas Form Details */}
      {isGasForm ? (
        <GasFormDetails
          isCp12={!!isCp12}
          isSR={!!isSR}
          isCommissioning={isCommissioning}
          isDecommissioning={isDecommissioning}
          isWarningNotice={isWarningNotice}
          isBreakdown={isBreakdown}
          isInstallation={isInstallation}
          cp12Payload={cp12Payload}
          srPayload={srPayload}
          commissioningPayload={commissioningPayload}
          decommissioningPayload={decommissioningPayload}
          warningNoticePayload={warningNoticePayload}
          breakdownPayload={breakdownPayload}
          installationPayload={installationPayload}
          lockedPayload={lockedPayload}
          savedEmails={savedEmails}
          hasUnsavedEmails={hasUnsavedEmails}
          isDark={isDark}
          theme={theme}
          onReminderToggle={handleReminderToggle}
          onOneTimeEmailsChange={(emails) => {
            setOneTimeEmails(emails);
            setHasUnsavedEmails(true);
          }}
          onSaveOneTimeEmails={handleSaveOneTimeEmails}
        />
      ) : (
        /* Non-gas-form document sections (invoice/quote) */
        <Animated.View entering={FadeInDown.delay(100).springify()}>
          {/* Customer */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, isDark && {color: theme.text.muted}]}>Customer</Text>
            <View style={[styles.card, isDark && {backgroundColor: theme.surface.card, shadowColor: 'transparent'}]}>
              <Text style={[styles.customerName, isDark && {color: theme.text.title}]}>{doc.customer_snapshot?.name || 'Unknown'}</Text>
              {doc.customer_snapshot?.company_name ? (
                <Text style={[styles.customerDetail, isDark && {color: theme.text.muted}]}>{doc.customer_snapshot.company_name}</Text>
              ) : null}
              <Text style={[styles.customerDetail, isDark && {color: theme.text.muted}]}>
                {doc.customer_snapshot?.address || 'No address'}
              </Text>
            </View>
          </View>

          {/* Line Items */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, isDark && {color: theme.text.muted}]}>Items</Text>
            <View style={[styles.card, isDark && {backgroundColor: theme.surface.card, shadowColor: 'transparent'}]}>
              {doc.items?.map((item: any, idx: number) => (
                <View key={idx} style={[styles.itemRow, idx > 0 && {borderTopWidth: 1, borderTopColor: isDark ? theme.surface.divider : DS.border, paddingTop: 10}]}>
                  <View style={{flex: 1, paddingRight: 12}}>
                    <Text style={[styles.itemDesc, isDark && {color: theme.text.title}]} numberOfLines={2}>{stripHtml(item.description) || 'Item'}</Text>
                    {item.quantity > 1 ? (
                      <Text style={[styles.itemMeta, tabular, isDark && {color: theme.text.muted}]}>{item.quantity} × {fmtCurrency(item.unitPrice)}</Text>
                    ) : null}
                  </View>
                  <Text style={[styles.itemTotal, tabular, isDark && {color: theme.text.title}]}>{fmtCurrency(item.quantity * item.unitPrice)}</Text>
                </View>
              ))}

              <View style={[styles.totalsDivider, isDark && {backgroundColor: theme.surface.divider}]} />
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, isDark && {color: theme.text.title}]}>Total</Text>
                <Text style={[styles.totalValue, tabular, {color: isDark ? theme.text.title : DS.textPrimary}]}>{fmtCurrency(resolveDocumentGrandTotal(doc as any))}</Text>
              </View>
            </View>
          </View>

          {/* Notes */}
          {doc.notes && !doc.notes.includes('CP12') && !doc.notes.includes('Gas Safety Certificate') ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, isDark && {color: theme.text.muted}]}>Notes</Text>
              <View style={[styles.card, isDark && {backgroundColor: theme.surface.card, shadowColor: 'transparent'}]}>
                <Text style={[styles.notesText, isDark && {color: theme.text.body}]}>{doc.notes}</Text>
              </View>
            </View>
          ) : null}

          {/* Status Actions */}
          <View style={styles.section}>
            <Text style={[styles.sectionLabel, isDark && {color: theme.text.muted}]}>Update Status</Text>
            <View style={styles.statusGrid}>
              {statuses.map((s) => (
                <StatusPill
                  key={s}
                  label={s}
                  status={s}
                  selected={doc.status === s}
                  onPress={isBusy ? undefined : () => updateStatus(s)}
                />
              ))}
            </View>
          </View>

          {(isInvoice && (xeroConnected || syncToXero)) ? (
            <View style={styles.section}>
              <Text style={[styles.sectionLabel, isDark && {color: theme.text.muted}]}>Xero Sync</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => updateSyncToXero(!syncToXero)}
                style={[
                  styles.card,
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  },
                  isDark && {backgroundColor: theme.surface.card, shadowColor: 'transparent'},
                ]}
              >
                <View style={{flex: 1, paddingRight: 12}}>
                  <Text style={{fontSize: 16, fontWeight: '700', color: isDark ? theme.text.title : UI.text.title}}>
                    Sync this invoice to Xero
                  </Text>
                  <Text style={{marginTop: 6, fontSize: 13, lineHeight: 18, color: isDark ? theme.text.muted : UI.text.muted}}>
                    GasPilot will push this invoice to Xero when you share it, email it, or move it out of Draft.
                  </Text>
                </View>
                <View
                  style={{
                    width: 50,
                    height: 30,
                    borderRadius: 15,
                    backgroundColor: syncToXero ? '#13B5EA' : '#CBD5E1',
                    padding: 3,
                    justifyContent: 'center',
                  }}
                >
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: '#FFFFFF',
                      alignSelf: syncToXero ? 'flex-end' : 'flex-start',
                    }}
                  />
                </View>
              </TouchableOpacity>
            </View>
          ) : null}
        </Animated.View>
      )}

      {/* ─── Action Buttons ──────────────────────────────── */}
      {/* Primary: Share (solid blue). Secondary: View PDF + Send Email,
          two half-width dark-grey buttons in a single row. */}
      <Animated.View entering={FadeInDown.delay(200).springify()} style={styles.actionsSection}>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={handleShare}
          disabled={isBusy}
          activeOpacity={0.85}
        >
          {sharing ? (
            <ActivityIndicator color={DS.accentText} size="small" />
          ) : (
            <>
              <Ionicons name="share-outline" size={20} color={DS.accentText} />
              <Text style={styles.primaryBtnText}>Share</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={styles.secondaryRow}>
          {/* View PDF */}
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={isGasForm ? handleViewCertificate : handleViewDocument}
            disabled={isBusy}
            activeOpacity={0.85}
          >
            {viewing ? (
              <ActivityIndicator color={DS.secondaryText} size="small" />
            ) : (
              <>
                <Ionicons name="document-text-outline" size={18} color={DS.secondaryText} />
                <Text style={styles.secondaryBtnText}>View PDF</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Send Email */}
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={openSendEmailModal}
            disabled={isBusy}
            activeOpacity={0.85}
          >
            {sendingEmail ? (
              <ActivityIndicator color={DS.secondaryText} size="small" />
            ) : (
              <>
                <Ionicons name="mail-outline" size={18} color={DS.secondaryText} />
                <Text style={styles.secondaryBtnText}>Send Email</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Bill for the work. Gas forms only — an invoice does not need a
            button that raises another invoice. The source document id is all
            that is passed; the invoice screen reads the landlord, the property
            and the work from the row itself, so the two screens cannot
            disagree about what was on the certificate. */}
        {isGasForm ? (
          <TouchableOpacity
            style={styles.invoiceBtn}
            onPress={() => {
              hapticLight();
              router.push({
                pathname: '/(app)/invoice' as any,
                params: {fromDocument: doc.id},
              });
            }}
            disabled={isBusy}
            activeOpacity={0.85}
          >
            <Ionicons name="receipt-outline" size={18} color={DS.accent} />
            <Text style={styles.invoiceBtnText}>Create invoice from this</Text>
          </TouchableOpacity>
        ) : null}

        {isOverdue ? (
          <TouchableOpacity
            style={[styles.overdueBtn]}
            onPress={openOverdueModal}
            disabled={isBusy || sendingOverdue}
            activeOpacity={0.85}
          >
            <Ionicons name="alarm-outline" size={18} color="#fff" />
            <Text style={styles.overdueBtnText}>Send overdue reminder</Text>
          </TouchableOpacity>
        ) : null}
      </Animated.View>

      {/* Overdue reminder preview + send */}
      <Modal visible={showOverdueModal} transparent animationType="slide" onRequestClose={() => setShowOverdueModal(false)}>
        <View style={styles.overdueModalBackdrop}>
          <View style={[styles.overdueModalCard, isDark && {backgroundColor: theme.surface.card}]}>
            <View style={styles.overdueModalHeader}>
              <Text style={[styles.overdueModalTitle, isDark && {color: theme.text.title}]}>Overdue reminder</Text>
              <TouchableOpacity onPress={() => setShowOverdueModal(false)}>
                <Ionicons name="close" size={22} color={isDark ? theme.text.muted : UI.text.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView automaticallyAdjustKeyboardInsets style={{maxHeight: 420}} keyboardShouldPersistTaps="handled">
              <Text style={[styles.overdueFieldLabel, isDark && {color: theme.text.muted}]}>Subject</Text>
              <TextInput
                style={[styles.overdueInput, isDark && {color: theme.text.title, borderColor: theme.surface.border, backgroundColor: theme.surface.elevated}]}
                value={overdueSubject}
                onChangeText={setOverdueSubject}
                multiline
              />
              <Text style={[styles.overdueFieldLabel, isDark && {color: theme.text.muted}]}>Message preview</Text>
              <View style={[styles.overduePreviewBox, isDark && {borderColor: theme.surface.border, backgroundColor: theme.surface.elevated}]}>
                {overduePreview.bodyLines.map((line, i) => (
                  <Text key={i} style={[styles.overduePreviewText, isDark && {color: theme.text.body}]}>{line}</Text>
                ))}
                <Text style={[styles.overduePreviewNote, isDark && {color: theme.text.muted}]}>A PDF copy of the invoice will be attached.</Text>
              </View>
              <Text style={[styles.overdueFieldLabel, isDark && {color: theme.text.muted}]}>Recipients</Text>
              <EmailRecipientsList
                defaultEmails={overdueRecipients}
                additionalEmails={[]}
                onDefaultEmailsChange={setOverdueRecipients}
                onAdditionalEmailsChange={() => {}}
              />
            </ScrollView>
            <TouchableOpacity
              style={[styles.overdueSendBtn, sendingOverdue && {opacity: 0.6}]}
              onPress={handleSendOverdue}
              disabled={sendingOverdue}
              activeOpacity={0.85}
            >
              {sendingOverdue ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <>
                  <Ionicons name="send" size={18} color="#fff" />
                  <Text style={styles.overdueSendBtnText}>Send reminder</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Overflow Menu */}
      <Modal visible={showOverflowMenu} transparent animationType="fade" onRequestClose={() => setShowOverflowMenu(false)}>
        <TouchableOpacity style={{flex: 1}} activeOpacity={1} onPress={() => setShowOverflowMenu(false)}>
          <View style={{position: 'absolute', top: insets.top + 50, right: 16, backgroundColor: isDark ? theme.surface.card : '#fff', borderRadius: 12, paddingVertical: 4, minWidth: 180, shadowColor: '#000', shadowOffset: {width: 0, height: 4}, shadowOpacity: 0.15, shadowRadius: 12, elevation: 8, borderWidth: isDark ? 1 : 0, borderColor: theme.surface.border}}>
            <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12}} onPress={handleOverflowEdit}>
              <Ionicons name="create-outline" size={18} color={isDark ? theme.text.title : UI.text.title} />
              <Text style={{fontSize: 15, fontWeight: '600', color: isDark ? theme.text.title : UI.text.title}}>Edit</Text>
            </TouchableOpacity>
            {isGasForm ? (
              <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12}} onPress={handleOverflowDuplicate}>
                <Ionicons name="copy-outline" size={18} color={isDark ? theme.text.title : UI.text.title} />
                <Text style={{fontSize: 15, fontWeight: '600', color: isDark ? theme.text.title : UI.text.title}}>Duplicate</Text>
              </TouchableOpacity>
            ) : null}
            <View style={{height: 1, backgroundColor: isDark ? theme.surface.divider : UI.surface.elevated, marginHorizontal: 12}} />
            <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12}} onPress={() => {setShowOverflowMenu(false); handleDelete();}}>
              <Ionicons name="trash-outline" size={18} color={Colors.danger} />
              <Text style={{fontSize: 15, fontWeight: '600', color: Colors.danger}}>Delete</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={showEmailModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowEmailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView behavior={undefined}>
            <View style={[styles.modalCard, isDark && {backgroundColor: theme.surface.card}]}>
              <Text style={[styles.modalTitle, isDark && {color: theme.text.title}]}>Send Document Email</Text>

              <Text style={[styles.modalLabel, isDark && {color: theme.text.body}]}>Subject</Text>
              <TextInput
                style={[styles.modalInput, {backgroundColor: isDark ? theme.surface.elevated : DS.secondaryFillLight, borderColor: isDark ? theme.surface.border : DS.border, color: isDark ? theme.text.title : DS.textPrimary}, {marginBottom: 16}]}
                value={emailSubject}
                onChangeText={setEmailSubject}
                placeholder="Email subject line"
                placeholderTextColor={isDark ? theme.text.placeholder : UI.text.muted}
                autoCapitalize="sentences"
              />

              <EmailRecipientsList
                defaultEmails={defaultSendEmails}
                additionalEmails={additionalSendEmails}
                onAdditionalEmailsChange={setAdditionalSendEmails}
                onDefaultEmailsChange={setDefaultSendEmails}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalCancelBtn, isDark && {backgroundColor: theme.surface.elevated}, sendingEmail && {opacity: 0.4}]}
                  onPress={() => setShowEmailModal(false)}
                  disabled={sendingEmail}
                >
                  <Text style={[styles.modalCancelText, isDark && {color: theme.text.body}]}>Cancel</Text>
                </TouchableOpacity>

                {/* Fixed-width primary: keeps its label + shows a spinner while
                    sending (never spinner-only). Plain touchable — GestureDetector
                    does not work reliably inside a RN Modal. */}
                <TouchableOpacity
                  style={[styles.modalSendBtn, {minWidth: 128, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8}, sendingEmail && {opacity: 0.85}]}
                  onPress={() => { hapticLight(); handleSendEmail(); }}
                  disabled={sendingEmail}
                  activeOpacity={0.85}
                >
                  <Text style={styles.modalSendText}>{sendingEmail ? 'Sending…' : 'Send'}</Text>
                  {sendingEmail ? <ActivityIndicator color={UI.text.white} size="small" /> : null}
                </TouchableOpacity>
              </View>
            </View>

            {/* 400ms success checkmark, then dismiss into the updated tracker. */}
            <SuccessCheck
              visible={emailSuccess}
              onDone={() => {
                setEmailSuccess(false);
                setShowEmailModal(false);
                fetchEmailStatus();
                setConfetti((n) => n + 1);
              }}
            />
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </ScrollView>
    <ConfettiBurst trigger={confetti} />
    </>
  );
}

// ──────────────────────────────────────────────────────────────────────────
// EmailTracker — live per-recipient delivery view.
// ──────────────────────────────────────────────────────────────────────────

type EmailEventRow = {
  recipient: string;
  status: string;
  updated_at: string;
  created_at: string;
};

/** Pulsing dot used on the most-recent reached stage per recipient. */
function PulseDot({color}: {color: string}) {
  const opacity = useSharedValue(0.35);
  React.useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.05, {duration: 800, easing: Easing.inOut(Easing.quad)}),
        withTiming(0.35, {duration: 800, easing: Easing.inOut(Easing.quad)}),
      ),
      -1,
    );
  }, [opacity]);
  const ring = useAnimatedStyle(() => ({opacity: opacity.value}));
  return (
    <View style={{width: 14, height: 14, justifyContent: 'center', alignItems: 'center'}}>
      <Animated.View style={[{position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: color}, ring]} />
      <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: color}} />
    </View>
  );
}

function formatRel(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 0 || ms < 60_000) return 'just now';
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
}

function EmailTracker({events, isDark, theme}: {events: EmailEventRow[]; isDark: boolean; theme: any}) {
  // Each "send" is its own email_events row (its own created_at + resend_message_id)
  // that the webhook advances sent → delivered/opened or → bounced. A resend after a
  // bounce creates a *newer* row, so we always show the most recent attempt per
  // recipient — never let a stale bounce outrank a fresh resend.
  const byRecipient = new Map<string, EmailEventRow>();
  for (const e of events) {
    const cur = byRecipient.get(e.recipient);
    if (!cur || e.created_at > cur.created_at) byRecipient.set(e.recipient, e);
  }
  let rows = Array.from(byRecipient.values());

  // Once the customer's email is fixed and re-sent (often to a *different* address),
  // the old bounced attempt is stale. Hide bounced/complained rows that a newer
  // successful send (to any address) has superseded, so a resolved bounce disappears.
  const SUCCESS_PATH = new Set(['sent', 'delivered', 'opened']);
  const latestSuccessAt = rows.reduce<string>(
    (max, r) => (SUCCESS_PATH.has(r.status) && r.created_at > max ? r.created_at : max),
    '',
  );
  rows = rows.filter(
    (r) => !((r.status === 'bounced' || r.status === 'complained') && r.created_at < latestSuccessAt),
  );

  rows = rows.sort((a, b) => a.recipient.localeCompare(b.recipient));

  const dim = isDark ? theme.text.muted : '#94A3B8';
  const line = isDark ? theme.surface.border : '#E2E8F0';
  const lineOn = '#059669';

  return (
    <View style={{marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: isDark ? theme.surface.divider : UI.surface.elevated}}>
      {rows.map((row, idx) => {
        const sent = true;
        const delivered = row.status === 'delivered' || row.status === 'opened';
        const opened = row.status === 'opened';
        const bounced = row.status === 'bounced';
        const complained = row.status === 'complained';

        // Most-recent reached stage gets the pulse.
        const latestStage = opened ? 'opened' : (delivered ? 'delivered' : (bounced || complained ? 'middle' : 'sent'));

        // Success path is a single colour (green) end-to-end; only genuine
        // failures (bounce/spam) break to red.
        const middleLabel = bounced ? 'Bounced' : complained ? 'Spam' : 'Delivered';
        const middleColor = bounced || complained ? '#DC2626' : (delivered ? '#059669' : dim);
        const sentColor = '#059669';
        const openedColor = opened ? '#059669' : dim;

        const sentLineActive = delivered || bounced || complained;
        const middleLineActive = opened;

        return (
          <View key={row.recipient} style={{marginBottom: idx === rows.length - 1 ? 0 : 16}}>
            {/* Recipient email */}
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8}}>
              <Ionicons name="mail-outline" size={13} color={dim} />
              <Text style={{fontSize: 13, fontWeight: '600', color: isDark ? theme.text.body : '#0F172A', flex: 1}} numberOfLines={1}>
                {row.recipient}
              </Text>
            </View>

            {/* Stages: dot — line — dot — line — dot */}
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
              {latestStage === 'sent' ? <PulseDot color={sentColor} /> : <StaticDot color={sentColor} />}
              <View style={{flex: 1, height: 2, backgroundColor: sentLineActive ? lineOn : line, marginHorizontal: 4}} />
              {latestStage === 'delivered' || latestStage === 'middle'
                ? <PulseDot color={middleColor} />
                : <StaticDot color={middleColor} dim={!delivered && !bounced && !complained} />}
              <View style={{flex: 1, height: 2, backgroundColor: middleLineActive ? lineOn : line, marginHorizontal: 4}} />
              {latestStage === 'opened'
                ? <PulseDot color={openedColor} />
                : <StaticDot color={openedColor} dim={!opened} />}
            </View>

            {/* Labels + timestamps under each dot */}
            <View style={{flexDirection: 'row', justifyContent: 'space-between', marginTop: 6}}>
              <StageLabel label="Sent" time={formatRel(row.created_at)} active color={sentColor} dimColor={dim} />
              <StageLabel
                label={middleLabel}
                time={delivered || bounced || complained ? formatRel(row.updated_at) : 'waiting'}
                active={delivered || bounced || complained}
                color={middleColor}
                dimColor={dim}
              />
              <StageLabel
                label="Opened"
                time={opened ? formatRel(row.updated_at) : 'waiting'}
                active={opened}
                color={openedColor}
                dimColor={dim}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function StaticDot({color, dim}: {color: string; dim?: boolean}) {
  return (
    <View style={{width: 14, height: 14, justifyContent: 'center', alignItems: 'center'}}>
      <View style={{width: 8, height: 8, borderRadius: 4, backgroundColor: dim ? 'transparent' : color, borderWidth: dim ? 1.5 : 0, borderColor: color}} />
    </View>
  );
}

function StageLabel({label, time, active, color, dimColor}: {label: string; time: string; active: boolean; color: string; dimColor: string}) {
  return (
    <View style={{flex: 1, alignItems: 'center'}}>
      <Text style={{fontSize: 10, fontWeight: '800', color: active ? color : dimColor, letterSpacing: 0.3, textTransform: 'uppercase'}}>{label}</Text>
      <Text style={{fontSize: 10, color: dimColor, marginTop: 2, fontWeight: '500'}} numberOfLines={1}>{time}</Text>
    </View>
  );
}
