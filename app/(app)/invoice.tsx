// ============================================
// FILE: app/(app)/invoice.tsx
// Saves to `documents` table (not jobs)
// Uses shared CustomerSelector + auto-prefills from job
// ============================================

import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import {router, useLocalSearchParams} from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {FadeIn, FadeInDown, FadeInUp} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  buildCustomerInsert,
  buildCustomerSnapshot,
  buildJobAddressPayload,
  CustomerFormData,
  CustomerSelector,
  EMPTY_CUSTOMER_FORM,
  getJobAddress,
  prefillFromJob,
  resolveBillingAddressFields,
  resolveSiteAddressFields,
} from '../../components/CustomerSelector';
import ConfettiBurst from '../../components/ConfettiBurst';
import {upsertSiteAddress} from '../../components/forms';
import {GlassIconButton} from '../../components/GlassIconButton';
import ProPaywallModal from '../../components/ProPaywallModal';
import RichTextLineInput from '../../components/RichTextLineInput';
import {UI} from '../../constants/theme';
import {DS, secondaryColors, tabular} from '../../constants/designSystem';
import {supabase} from '../../src/config/supabase';
import {useAuth} from '../../src/context/AuthContext';
import {useSubscription} from '../../src/context/SubscriptionContext';
import {useAppTheme} from '../../src/context/ThemeContext';
import {
  DocumentData,
  generateDocument,
  generateDocumentBase64,
  generateDocumentUrl,
  LineItem,
} from '../../src/services/DocumentGenerator';
import {sanitizeRecipients, sendCp12CertificateEmail} from '../../src/services/email';
import {getNextInvoiceReference} from '../../src/services/formDocumentService';
import {scheduleInvoiceOverdueReminder} from '../../src/services/notifications';
import {computeDocumentTotals} from '../../src/utils/documentTotals';
import {formatHumanDate, parseHumanDateMs} from '../../src/utils/humanDate';
import DateField from '../../components/DateField';
import {
  buildInvoiceLineFromDocument,
  resolvePropertyFieldsFromPayload,
} from '../../src/utils/invoiceFromDocument';
import {parseLockedPayload} from '../../src/services/pdf/registry';
import {alertError} from '../../src/utils/errorAlert';
import {useKeyboardVisible} from '../../src/hooks/useKeyboardVisible';


// ─── Design tokens ──────────────────────────────────────────────────
const GLASS_BG =
  Platform.OS === 'ios' ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.92)';
const GLASS_BORDER = 'rgba(255,255,255,0.80)';

const fmtCurrency = (n: number) =>
  `£${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

export default function CreateInvoiceScreen() {
  const {id, editId, fromDocument} = useLocalSearchParams<{id?: string; editId?: string; fromDocument?: string}>();
  const {userProfile} = useAuth();
  const {isPro} = useSubscription();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  // ─── Customer (shared component) ──────────────────────────────
  const [customerForm, setCustomerForm] =
    useState<CustomerFormData>(EMPTY_CUSTOMER_FORM);
  const [prefilled, setPrefilled] = useState(false);

  // ─── Invoice Meta ─────────────────────────────────────────────
  const [invoiceNumber, setInvoiceNumber] = useState('INV-0001');
  const [invoiceRef, setInvoiceRef] = useState('');
  // The date the invoice was issued. Held in state and persisted, because it
  // used to be generated fresh at PDF-render time — so re-saving or even just
  // re-previewing an old invoice stamped today's date onto it.
  const [issueDate, setIssueDate] = useState(formatHumanDate(new Date()));
  const [dueDate, setDueDate] = useState('');
  const [items, setItems] = useState<LineItem[]>([
    {description: '', quantity: 1, unitPrice: 0, vatPercent: 0},
  ]);
  const [discountPercent, setDiscountPercent] = useState('0');
  const [notes, setNotes] = useState('');
  const [paymentInfo, setPaymentInfo] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [syncToXero, setSyncToXero] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [viewingPdf, setViewingPdf] = useState(false);
  const [confetti, setConfetti] = useState(0);
  const [focusedDescIdx, setFocusedDescIdx] = useState<number | null>(null);

  // Scrolling the focused description into view.
  //
  // RichTextLineInput expands from a 48px preview to a ~304px editor on focus.
  // Inside a KeyboardAvoidingView the ScrollView is simultaneously being
  // shrunk by the keyboard, so an item near the bottom expands straight under
  // it — the editor was only recoverable by deleting text until the WebView's
  // own scroll-to-caret brought it back. Each line card is a direct child of
  // the scroll content, so its onLayout y is already the offset we need.
  const scrollRef = useRef<ScrollView>(null);
  const lineRowY = useRef<Record<number, number>>({});

  const handleDescriptionFocus = useCallback((index: number) => {
    setFocusedDescIdx(index);
    // Wait for the expand animation to start and the keyboard frame to settle,
    // then park the row near the top so the editor and its toolbar both fit.
    setTimeout(() => {
      const y = lineRowY.current[index];
      if (y === undefined) return;
      scrollRef.current?.scrollTo({y: Math.max(y - 12, 0), animated: true});
    }, 120);
  }, []);

  // ─── Job link (if coming from a job) ──────────────────────────
  const [jobId, setJobId] = useState<string | null>(null);
  // ─── Edit mode (editing existing document) ────────────────────
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [savedDocId, setSavedDocId] = useState<string | null>(null);
  const [originalStatus, setOriginalStatus] = useState<string | null>(null);
  const {theme, isDark} = useAppTheme();

  useEffect(() => {
    loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile, id, editId, fromDocument]);

  const loadInitialData = async () => {
    if (!userProfile?.company_id) return;

    const {data: xeroStatus} = await supabase
      .from('xero_connection_status')
      .select('tenant_name')
      .eq('company_id', userProfile.company_id)
      .maybeSingle();
    const hasXeroConnection = !!xeroStatus;

    // ─── Edit mode: load existing document ─────────────────────
    if (editId) {
      const {data: existingDoc} = await supabase
        .from('documents')
        .select('*')
        .eq('id', editId)
        .single();

      if (existingDoc) {
        setEditingDocId(existingDoc.id);
        setOriginalStatus(existingDoc.status);
        // New format stores INV-0001 in reference; old format stored job ref there
        const ref = existingDoc.reference || '';
        if (ref.startsWith('INV-')) {
          setInvoiceNumber(ref);
        } else {
          setInvoiceNumber(String(existingDoc.number || 1));
          if (ref) setInvoiceRef(ref);
        }
        setDueDate(existingDoc.expiry_date || '');
        // Rows written before issue_date existed fall back to when the invoice
        // was actually created — never to today, which is what re-dated them.
        setIssueDate(
          existingDoc.issue_date
            || (existingDoc.created_at ? formatHumanDate(new Date(existingDoc.created_at)) : ''),
        );
        setItems(existingDoc.items?.length ? existingDoc.items : [{description: '', quantity: 1, unitPrice: 0, vatPercent: 0}]);
        setDiscountPercent(String(existingDoc.discount_percent || 0));
        setNotes(existingDoc.notes || '');
        setPaymentInfo(existingDoc.payment_info || '');
        setSyncToXero(!!existingDoc.sync_to_xero);
        setJobId(existingDoc.job_id || null);

        const snap = existingDoc.customer_snapshot;
        const jobAddr = existingDoc.job_address;
        // buildJobAddressPayload deliberately mirrors the billing address into
        // job_address when "same as billing" is ticked, so PDF consumers always
        // have a property address. That mirror must not be loaded back into the
        // *editable* site fields: doing so meant unticking the toggle handed the
        // user the landlord's address pre-filled as the site address.
        const siteFields = resolveSiteAddressFields(jobAddr, snap);
        // Prefers snap.billing_* over snap.address_line_1. Documents saved
        // before the snapshot fix hold the SITE address in address_line_1 and
        // the landlord's real address in billing_address_line_1, so reading
        // the billing keys first repairs those rows as they are opened.
        const billingFields = resolveBillingAddressFields(snap);
        if (snap) {
          setCustomerForm({
            customerId: existingDoc.customer_id || null,
            customerName: snap.name || '',
            customerCompany: snap.company_name || '',
            addressLine1: billingFields.addressLine1,
            addressLine2: billingFields.addressLine2,
            city: billingFields.city,
            region: '',
            postCode: billingFields.postCode,
            phone: snap.phone || '',
            email: snap.email || '',
            ...siteFields,
            siteContactName: '',
            siteContactEmail: '',
            siteContactPhone: '',
            siteContactTitle: '',
          });
          // Don't lock fields in edit mode - show all fields editable
        }
      }
      setLoading(false);
      return;
    }

    // ─── New invoice mode ──────────────────────────────────────
    const {data: companyData} = await supabase
      .from('companies')
      .select('settings')
      .eq('id', userProfile.company_id)
      .single();

    if (companyData?.settings) {
      const s = companyData.settings;
      if (s.invoiceNotes) setPaymentInfo(s.invoiceNotes);
      if (s.invoiceTerms) setPaymentTerms(s.invoiceTerms);
    }
    setSyncToXero(hasXeroConnection);

    // Get next invoice reference (per-company, e.g. INV-0001)
    try {
      const nextRef = await getNextInvoiceReference(false, userProfile.company_id);
      setInvoiceNumber(nextRef);
    } catch {
      // fallback handled by default state
    }

    const due = new Date();
    due.setDate(due.getDate() + 14);
    setDueDate(
      due.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    );

    if (id && id !== 'new' && id !== '[id]') {
      const {data: jobData} = await supabase
        .from('jobs')
        .select('*')
        .eq('id', id)
        .single();

      if (jobData) {
        setJobId(jobData.id);
        const prefillData = prefillFromJob(jobData);
        setCustomerForm(prefillData);
        setPrefilled(true);
        setInvoiceRef(jobData.reference || '');
        if (jobData.title) {
          setItems([
            {
              description: jobData.title,
              quantity: 1,
              unitPrice: jobData.price || 0,
              vatPercent: 0,
            },
          ]);
        }
        if (jobData.notes) setNotes(jobData.notes);
      }
    }

    // ─── Raised from a finished certificate ────────────────────
    //
    // Everything comes off the source document: the landlord from the
    // snapshot's billing keys, the property from job_address, and the line
    // description from the locked payload. Read through the same two helpers
    // the edit path uses, so a certificate saved before the snapshot fix
    // prefills the landlord's real address rather than the site's.
    if (fromDocument) {
      const {data: sourceDoc} = await supabase
        .from('documents')
        .select('id, reference, type, issue_date, customer_id, customer_snapshot, job_address, job_id, payment_info')
        .eq('id', fromDocument)
        .maybeSingle();

      if (sourceDoc) {
        const snap = sourceDoc.customer_snapshot;
        const billingFields = resolveBillingAddressFields(snap);
        const payload = parseLockedPayload(sourceDoc.payment_info);

        // The property the work happened at. A gas form keeps it only in its
        // locked payload — the row's job_address is never written by the form
        // flows — so falling back to the row means mirroring the landlord's
        // address into the site fields, which is wrong for every landlord who
        // does not live in the property they let.
        const siteFields = resolvePropertyFieldsFromPayload(payload, billingFields)
          ?? resolveSiteAddressFields(sourceDoc.job_address, snap);

        if (snap) {
          setCustomerForm({
            customerId: sourceDoc.customer_id || null,
            customerName: snap.name || '',
            customerCompany: snap.company_name || '',
            addressLine1: billingFields.addressLine1,
            addressLine2: billingFields.addressLine2,
            city: billingFields.city,
            region: '',
            postCode: billingFields.postCode,
            phone: snap.phone || '',
            email: snap.email || '',
            ...siteFields,
            siteContactName: snap.site_contact_name || '',
            siteContactEmail: snap.site_contact_email || '',
            siteContactPhone: '',
            siteContactTitle: '',
          });
          // Deliberately not setPrefilled(true): that shows a green
          // confirmation banner and locks the fields behind an edit button.
          // The banner says what the filled-in fields already show, and a
          // prefilled address is exactly the thing worth correcting.
        }

        // Carries the job link through, so an invoice raised from a
        // certificate that came from a job stays attached to that job.
        if (sourceDoc.job_id) setJobId(sourceDoc.job_id);

        setItems([buildInvoiceLineFromDocument(sourceDoc, payload)]);
      }
    }

    setLoading(false);
  };

  // ─── Line Items ───────────────────────────────────────────────
  const addLineItem = () =>
    setItems([
      ...items,
      {description: '', quantity: 1, unitPrice: 0, vatPercent: 0},
    ]);
  const removeLineItem = (index: number) =>
    setItems(items.filter((_, i) => i !== index));
  const updateItem = (
    index: number,
    field: keyof LineItem,
    value: string,
  ) => {
    const updated = [...items];
    if (field === 'description') updated[index].description = value;
    else updated[index][field] = parseFloat(value) || 0;
    setItems(updated);
  };

  // Money comes from the shared calculator, which is also what builds the PDF.
  // This screen used to do `subtotal - discount` and leave VAT out, then save
  // that as `documents.total` — so the stored figure and the invoice the
  // customer received were different numbers.
  const {subtotal, discountAmount: discount, vat, grandTotal: total} =
    computeDocumentTotals({items, discountPercent});

  // ─── Validate ─────────────────────────────────────────────────
  const validate = (): boolean => {
    if (items.length === 0 || !items.some((i) => i.description.trim())) {
      Alert.alert('Error', 'Add at least one item with a description.');
      return false;
    }
    return true;
  };

  // ─── Build document data ──────────────────────────────────────
  const buildDocData = (): {
    snapshot: any;
    jobAddr: any;
    today: string;
  } => {
    const today = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const snapshot = buildCustomerSnapshot(customerForm);
    const jobAddr = getJobAddress(customerForm);
    return {snapshot, jobAddr, today};
  };

  // DocumentData for PDF generation / preview, built from the current (possibly
  // unsaved) form state. Shared by generate, email and preview paths.
  const buildInvoiceDocData = (statusOverride?: string): DocumentData => {
    const {jobAddr, today} = buildDocData();
    return {
      type: 'invoice',
      number: parseInt(invoiceNumber.replace(/\D/g, '')) || 1,
      reference: invoiceNumber || undefined,
      date: issueDate || today,
      expiryDate: dueDate || issueDate || today,
      status: statusOverride ?? (editingDocId ? (originalStatus || 'Unpaid') : 'Unpaid'),
      customerName: customerForm.customerName,
      customerCompany: customerForm.customerCompany || undefined,
      customerAddress1: customerForm.addressLine1,
      customerAddress2: customerForm.addressLine2 || undefined,
      customerCity: customerForm.city,
      customerPostcode: customerForm.postCode,
      customerEmail: customerForm.email || undefined,
      customerPhone: customerForm.phone || undefined,
      jobAddress1: jobAddr.jobAddress1,
      jobAddress2: jobAddr.jobAddress2 || undefined,
      jobCity: jobAddr.jobCity,
      jobPostcode: jobAddr.jobPostcode,
      items,
      discountPercent: parseFloat(discountPercent) || 0,
      partialPayment: 0,
      notes: notes || undefined,
      paymentInfo: paymentInfo || undefined,
    };
  };

  // ─── Preview PDF — opens a clean in-app viewer (no save) ──────
  const handlePreviewPdf = async () => {
    if (!userProfile?.company_id) return;
    if (!validate()) return;
    setViewingPdf(true);
    try {
      const url = await generateDocumentUrl(buildInvoiceDocData(), userProfile.company_id);
      await WebBrowser.openBrowserAsync(url);
    } catch (e: any) {
      alertError(e.message, 'open the preview');
    } finally {
      setViewingPdf(false);
    }
  };

  // ─── Save (shared for draft & generate) ──────────────────────
  const saveDocument = async (status: string, opts?: {silent?: boolean}): Promise<string | null> => {
    if (!userProfile?.company_id) return null;
    if (!validate()) return null;

    const isSavingDraft = status === 'Draft';
    if (isSavingDraft) setSaving(true); else setGenerating(true);

    try {
      const {snapshot, jobAddr} = buildDocData();

      let finalCustomerId = customerForm.customerId;
      if (!finalCustomerId) {
        const insertData = buildCustomerInsert(
          customerForm,
          userProfile.company_id,
        );
        const {data: newCust, error: custErr} = await supabase
          .from('customers')
          .insert(insertData)
          .select('id')
          .single();
        if (custErr) throw new Error('Failed to create new customer.');
        finalCustomerId = newCust.id;
      }

      // Reserve the invoice reference atomically for new invoices
      let finalInvoiceRef = invoiceNumber;
      if (!editingDocId) {
        try {
          finalInvoiceRef = await getNextInvoiceReference(true, userProfile.company_id);
        } catch {
          // Fall back to the previewed reference
        }
      }

      const docPayload = {
        company_id: userProfile.company_id,
        user_id: userProfile.id,
        type: 'invoice' as const,
        number: parseInt(finalInvoiceRef.replace(/\D/g, '')) || 1,
        reference: finalInvoiceRef,
        expiry_date: dueDate || null,
        issue_date: issueDate || null,
        status: editingDocId ? (originalStatus || status) : status,
        customer_id: finalCustomerId,
        customer_snapshot: snapshot,
        job_id: jobId || null,
        job_address: buildJobAddressPayload(customerForm),
        items,
        subtotal,
        discount_percent: parseFloat(discountPercent) || 0,
        total,
        notes: notes || null,
        payment_info: paymentInfo || null,
        sync_to_xero: syncToXero,
      };

      // editingDocId comes from route params (existing doc being edited).
      // savedDocId is set after the FIRST save in this session for a brand-new
      // invoice - without falling back to it, every subsequent save on the
      // same screen would re-insert a duplicate document row.
      const existingDocId = editingDocId ?? savedDocId;
      let resultDocId: string | null = existingDocId;

      if (existingDocId) {
        // Update existing document
        const {error} = await supabase
          .from('documents')
          .update(docPayload)
          .eq('id', existingDocId);
        if (error) throw error;
      } else {
        // Insert new document
        const {data: insertedDoc, error} = await supabase.from('documents').insert({
          ...docPayload,
          date: new Date().toISOString(),
        }).select('id').single();
        if (error) throw error;
        if (insertedDoc?.id) {
          setSavedDocId(insertedDoc.id);
          resultDocId = insertedDoc.id;
        }
      }

      // Save site/job address for future reuse
      if (jobAddr.jobAddress1 && jobAddr.jobPostcode) {
        void upsertSiteAddress(userProfile.company_id, {
          addressLine1: jobAddr.jobAddress1,
          addressLine2: jobAddr.jobAddress2 || '',
          city: jobAddr.jobCity || '',
          postCode: jobAddr.jobPostcode,
          tenantName: customerForm.siteContactName || '',
          tenantEmail: customerForm.siteContactEmail || '',
        });
      }

      // Schedule (or clear) a local "invoice overdue" reminder on this device.
      if (resultDocId) {
        const dueMs = parseHumanDateMs(dueDate);
        void scheduleInvoiceOverdueReminder({
          documentId: resultDocId,
          invoiceRef: finalInvoiceRef,
          customerName: customerForm.customerName,
          dueDateMs: dueMs,
          isPaid: docPayload.status === 'Paid',
        });
      }

      if (!opts?.silent) {
        const msg = editingDocId ? 'Invoice updated.' : 'Invoice saved.';
        if (editingDocId) {
          Alert.alert('Saved', msg, [
            {text: 'OK', onPress: () => router.back()},
          ]);
        } else {
          Alert.alert('Saved', msg);
        }
      }

      return resultDocId;
    } catch (e: any) {
      alertError(e.message, 'save this invoice');
      return null;
    } finally {
      setSaving(false);
      setGenerating(false);
    }
  };

  // ─── Save Draft ───────────────────────────────────────────────
  const handleSaveDraft = async () => {
    const docId = await saveDocument('Draft', {silent: true});
    if (docId) {
      router.replace({pathname: '/(app)/(tabs)/documents/[id]', params: {id: docId}} as any);
    }
  };

  // ─── Save & Generate PDF ──────────────────────────────────────
  const handleSaveAndGenerate = async () => {
    await saveDocument('Unpaid');

    // Generate PDF after save
    try {
      if (!userProfile?.company_id) return;
      await generateDocument(buildInvoiceDocData(), userProfile.company_id);
    } catch {
      // PDF generation is optional - save already succeeded
    }
  };

  // ─── Save & Send Email ──────────────────────────────────────
  const handleSaveAndEmail = async () => {
    if (!userProfile?.company_id) return;
    if (!validate()) return;

    const email = customerForm.email?.trim();
    if (!email) {
      Alert.alert('No Email', 'Add a customer email address to send an invoice.');
      return;
    }

    const recipients = sanitizeRecipients([email]);
    if (!recipients.length) {
      Alert.alert('Invalid Email', 'The customer email address is not valid.');
      return;
    }

    setEmailing(true);
    try {
      // Save first and get the document ID
      const docId = await saveDocument('Sent');
      if (!docId) throw new Error('Failed to save invoice.');

      // Build PDF data
      const {jobAddr, today} = buildDocData();
      const docData = buildInvoiceDocData('Sent');

      const pdfBase64 = await generateDocumentBase64(docData, userProfile.company_id);

      await sendCp12CertificateEmail({
        to: recipients,
        certRef: invoiceNumber,
        propertyAddress: `${jobAddr.jobAddress1}${jobAddr.jobCity ? `, ${jobAddr.jobCity}` : ''}${jobAddr.jobPostcode ? ` ${jobAddr.jobPostcode}` : ''}`,
        inspectionDate: today,
        nextDueDate: dueDate || '',
        landlordName: customerForm.customerName,
        tenantName: '',
        pdfBase64,
        formLabel: 'Invoice',
        documentId: docId,
      });

      // Best-effort: push to Xero if enabled for this invoice.
      if (syncToXero) {
        void supabase.functions
          .invoke('xero-push-invoice', {body: {document_id: docId}})
          .catch(() => { /* Xero not connected or push failed - silent */ });
      }

      // Subtle celebration on send, then confirm once it's had a moment to play.
      setConfetti((n) => n + 1);
      setTimeout(() => {
        Alert.alert('Sent', `Invoice emailed to ${recipients.join(', ')}.`, [
          {
            text: 'OK',
            // Open the saved invoice so the live delivery tracker (Sent · Delivered ·
            // Opened) is visible — same view you get when sending from document details.
            onPress: () => router.replace({pathname: '/(app)/(tabs)/documents/[id]', params: {id: docId}} as any),
          },
        ]);
      }, 850);
    } catch (e: any) {
      // Save already succeeded; only email failed
      if (e.message && !e.message.includes('save')) {
        Alert.alert('Email Failed', e.message || 'Invoice saved but email could not be sent.');
      }
    } finally {
      setEmailing(false);
    }
  };

  // ─── View PDF directly ─────────────────────────────────────
  const handleViewPdf = async () => {
    if (!userProfile?.company_id) return;
    setViewingPdf(true);
    try {
      const docData = buildInvoiceDocData(originalStatus || 'Draft');
      const pdfUrl = await generateDocumentUrl(docData, userProfile.company_id);
      await WebBrowser.openBrowserAsync(pdfUrl);
    } catch (e: any) {
      alertError(e.message, 'open the PDF');
    } finally {
      setViewingPdf(false);
    }
  };

  // ─── Share PDF ────────────────────────────────────────────────
  const handleSharePdf = async () => {
    if (!userProfile?.company_id) return;
    setViewingPdf(true);
    try {
      const docData = buildInvoiceDocData(originalStatus || 'Draft');
      await generateDocument(docData, userProfile.company_id, 'share');
    } catch (e: any) {
      alertError(e.message, 'share the PDF');
    } finally {
      setViewingPdf(false);
    }
  };

  // ──────────────────────────────────────────────────────────────
  // RENDER
  // ──────────────────────────────────────────────────────────────

  if (loading)
    return (
      <View style={st.center}>
        <ActivityIndicator size="large" color={UI.brand.primary} />
      </View>
    );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{flex: 1}}
    >
      <ProPaywallModal
        visible={!isPro}
        onDismiss={() => router.back()}
        featureTitle="Invoices & Quotes"
        featureDescription="Create professional invoices and quotes, track payments, and send them directly to your customers."
      />
      <LinearGradient
        colors={isDark ? theme.gradients.appBackground : UI.gradients.appBackground}
        style={{flex: 1}}
      >
        <ScrollView
          ref={scrollRef}
          style={st.container}
          contentContainerStyle={{
            paddingTop: insets.top + 10,
            // Extra room while a description is open, so even the last line
            // item can be scrolled clear of the keyboard.
            paddingBottom: focusedDescIdx !== null ? 360 : 80,
          }}
          showsVerticalScrollIndicator={false}
          // Without this the first tap on the formatting toolbar is swallowed
          // by the keyboard dismissal instead of applying the format.
          keyboardShouldPersistTaps="handled"
        >
          {/* ─── Header ─── */}
          <Animated.View
            entering={FadeInDown.duration(350).springify()}
            style={st.headerRow}
          >
            <GlassIconButton onPress={() => router.back()} />
            <View style={st.headerCenter}>
              <Text style={[st.screenTitle, isDark && {color: theme.text.title}]}>{editingDocId ? 'Edit Invoice' : 'New Invoice'}</Text>
              <Text style={[st.screenSubtitle, isDark && {color: theme.text.muted}]}>
                {editingDocId ? 'Update invoice details' : 'Create and send a professional invoice'}
              </Text>
            </View>
            <View style={{width: 42}} />
          </Animated.View>

          {/* ─── Invoice Meta ─── */}
          <Animated.View
            entering={FadeInDown.delay(50).duration(350).springify()}
            style={[st.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
          >
            <View style={st.cardHeader}>
              <View style={st.cardIconWrap}>
                <Ionicons name="document-text" size={18} color={UI.status.pending} />
              </View>
              <Text style={[st.cardTitle, isDark && {color: theme.text.title}]}>Invoice Details</Text>
            </View>

            <View style={st.row}>
              <View style={{flex: 1, marginRight: 8}}>
                <Text style={[st.label, isDark && {color: theme.text.muted}]}>Invoice #</Text>
                <TextInput
                  style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
                  value={invoiceNumber}
                  editable={false}
                />
              </View>
              <View style={{flex: 1}}>
                <DateField
                  label="Due Date"
                  value={dueDate}
                  onChange={setDueDate}
                  placeholder="No due date"
                  clearable
                  defaultDaysAhead={30}
                  isDark={isDark}
                  theme={theme}
                />
              </View>
            </View>
            <View style={st.row}>
              <View style={{flex: 1}}>
                <DateField
                  label="Issue Date"
                  value={issueDate}
                  onChange={setIssueDate}
                  isDark={isDark}
                  theme={theme}
                />
              </View>
            </View>
            {invoiceRef ? (
              <View style={st.refRow}>
                <Ionicons name="link" size={14} color={UI.brand.primary} />
                <Text style={st.refLabel}>Job Ref:</Text>
                <Text style={st.refValue}>{invoiceRef}</Text>
              </View>
            ) : null}
          </Animated.View>

          {/* ─── Prefill Banner ─── */}
          {prefilled && !editingDocId && (
            <Animated.View
              entering={FadeIn.duration(300)}
              style={st.prefillBanner}
            >
              <View style={st.prefillIconWrap}>
                <Ionicons name="checkmark" size={14} color={UI.status.complete} />
              </View>
              <Text style={st.prefillText}>
                Customer details prefilled from job
              </Text>
            </Animated.View>
          )}

          {/* ─── Customer Selector ─── */}
          <Animated.View
            entering={FadeInDown.delay(100).duration(350).springify()}
          >
            <CustomerSelector
              value={customerForm}
              onChange={setCustomerForm}
              mode="compact"
              showJobAddress={true}
              prefillMode={prefilled && !editingDocId ? 'locked' : 'none'}
            />
          </Animated.View>

          {prefilled && !editingDocId && (
            <TouchableOpacity
              style={st.editPrefillBtn}
              onPress={() => setPrefilled(false)}
            >
              <Ionicons name="create-outline" size={15} color={UI.brand.primary} />
              <Text style={st.editPrefillText}>Edit Customer Details</Text>
            </TouchableOpacity>
          )}

          {/* ─── Line Items ─── */}
          <Animated.View
            entering={FadeInDown.delay(150).duration(350).springify()}
            style={st.sectionHeader}
          >
            <View style={st.sectionLeft}>
              <View style={[st.cardIconWrap, {backgroundColor: 'rgba(99,102,241,0.1)'}]}>
                <Ionicons name="list" size={16} color={UI.brand.primary} />
              </View>
              <Text style={st.sectionTitle}>Line Items</Text>
            </View>
            <TouchableOpacity style={st.addBtn} onPress={addLineItem}>
              <Ionicons name="add" size={16} color={UI.brand.primary} />
              <Text style={st.addBtnText}>Add Item</Text>
            </TouchableOpacity>
          </Animated.View>

          {items.map((item, index) => (
            <Animated.View
              key={index}
              entering={FadeInDown.delay(180 + index * 50)
                .duration(300)
                .springify()}
              style={[st.lineCard, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
              onLayout={(e) => {lineRowY.current[index] = e.nativeEvent.layout.y;}}
            >
              <View style={st.lineHeader}>
                <View style={st.lineBadge}>
                  <Text style={st.lineBadgeText}>#{index + 1}</Text>
                </View>
                <Text style={st.lineTotal}>
                  {fmtCurrency(item.quantity * item.unitPrice)}
                </Text>
                {items.length > 1 && (
                  <TouchableOpacity
                    style={st.lineRemove}
                    onPress={() => removeLineItem(index)}
                  >
                    <Ionicons name="trash-outline" size={14} color={UI.brand.danger} />
                  </TouchableOpacity>
                )}
              </View>

              <RichTextLineInput
                value={item.description}
                onChangeText={(v) => updateItem(index, 'description', v)}
                placeholder="Description"
                isFocused={focusedDescIdx === index}
                onFocus={() => handleDescriptionFocus(index)}
                onBlur={() => {if (focusedDescIdx === index) setFocusedDescIdx(null);}}
                isDark={isDark}
                theme={theme}
              />

              <View style={st.row}>
                <View style={{flex: 1, marginRight: 6}}>
                  <Text style={[st.label, isDark && {color: theme.text.muted}]}>Qty</Text>
                  <TextInput
                    style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
                    value={String(item.quantity)}
                    onChangeText={(v) => updateItem(index, 'quantity', v)}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{flex: 1, marginRight: 6}}>
                  <Text style={[st.label, isDark && {color: theme.text.muted}]}>Unit Price</Text>
                  <TextInput
                    style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
                    value={String(item.unitPrice)}
                    onChangeText={(v) =>
                      updateItem(index, 'unitPrice', v)
                    }
                    keyboardType="numeric"
                  />
                </View>
                <View style={{flex: 1}}>
                  <Text style={[st.label, isDark && {color: theme.text.muted}]}>VAT %</Text>
                  <TextInput
                    style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
                    value={String(item.vatPercent)}
                    onChangeText={(v) =>
                      updateItem(index, 'vatPercent', v)
                    }
                    keyboardType="numeric"
                  />
                </View>
              </View>
            </Animated.View>
          ))}

          {/* ─── Discount ─── */}
          <Animated.View
            entering={FadeInDown.delay(200).duration(350).springify()}
            style={[st.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
          >
            <View style={st.cardHeader}>
              <View
                style={[
                  st.cardIconWrap,
                  {backgroundColor: 'rgba(239,68,68,0.1)'},
                ]}
              >
                <Ionicons name="pricetag" size={16} color={UI.brand.danger} />
              </View>
              <Text style={[st.cardTitle, isDark && {color: theme.text.title}]}>Discount</Text>
            </View>
            <TextInput
              style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
              value={discountPercent}
              onChangeText={setDiscountPercent}
              keyboardType="numeric"
              placeholder="0"
              placeholderTextColor={isDark ? theme.text.placeholder : '#94a3b8'}
            />
          </Animated.View>

          {/* ─── Totals ─── */}
          <Animated.View
            entering={FadeInDown.delay(250).duration(350).springify()}
            style={[st.totalsCard, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
          >
            <View style={st.totalsBody}>
              <View style={st.totalRow}>
                <Text style={st.totalLabel}>Subtotal</Text>
                <Text style={st.totalValue}>{fmtCurrency(subtotal)}</Text>
              </View>
              {parseFloat(discountPercent) > 0 && (
                <View style={st.totalRow}>
                  <Text style={st.totalLabel}>
                    Discount ({discountPercent}%)
                  </Text>
                  <Text style={[st.totalValue, {color: UI.brand.danger}]}>
                    -{fmtCurrency(discount)}
                  </Text>
                </View>
              )}
              {vat > 0 && (
                <View style={st.totalRow}>
                  <Text style={st.totalLabel}>VAT</Text>
                  <Text style={st.totalValue}>{fmtCurrency(vat)}</Text>
                </View>
              )}
              <View style={st.totalDivider} />
              <View style={st.totalRow}>
                <Text style={[st.grandTotalLabel, isDark && {color: theme.text.title}]}>Total</Text>
                <Text style={[st.grandTotalValue, isDark && {color: theme.text.title}]}>{fmtCurrency(total)}</Text>
              </View>
            </View>
          </Animated.View>

          {/* ─── Notes ─── */}
          <Animated.View
            entering={FadeInDown.delay(300).duration(350).springify()}
            style={[st.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}]}
          >
            <View style={st.cardHeader}>
              <View
                style={[
                  st.cardIconWrap,
                  {backgroundColor: 'rgba(59,130,246,0.1)'},
                ]}
              >
                <Ionicons name="chatbox-ellipses" size={16} color={UI.status.inProgress} />
              </View>
              <Text style={[st.cardTitle, isDark && {color: theme.text.title}]}>Notes</Text>
            </View>
            <TextInput
              style={[st.input, {minHeight: 60}, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
              value={notes}
              onChangeText={setNotes}
              placeholder="Any additional notes..."
              placeholderTextColor={isDark ? theme.text.placeholder : '#94a3b8'}
              multiline
            />
          </Animated.View>

          {/* Actions now live in the sticky bottom bar (below the ScrollView). */}

          {/* ─── Payment Terms & Instructions (at the bottom) ─── */}
          <Animated.View
            entering={FadeInDown.delay(400).duration(350).springify()}
            style={[st.card, isDark && {backgroundColor: theme.glass.bg, borderColor: theme.glass.border}, {marginTop: 8}]}
          >
            <View style={st.cardHeader}>
              <View
                style={[
                  st.cardIconWrap,
                  {backgroundColor: 'rgba(148,163,184,0.15)'},
                ]}
              >
                <Ionicons name="shield-checkmark" size={16} color={DS.iconNeutral} />
              </View>
              <Text style={[st.cardTitle, isDark && {color: theme.text.title}]}>Payment Terms</Text>
            </View>
            <Text style={[st.label, isDark && {color: theme.text.muted}]}>Terms</Text>
            <TextInput
              style={[st.input, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
              value={paymentTerms}
              onChangeText={setPaymentTerms}
              placeholder="e.g. 14 days, Net 30..."
              placeholderTextColor={isDark ? theme.text.placeholder : '#94a3b8'}
            />
            <Text style={[st.label, {marginTop: 8}, isDark && {color: theme.text.muted}]}>Payment Instructions</Text>
            <TextInput
              style={[st.input, {minHeight: 80}, isDark && {backgroundColor: theme.surface.elevated, borderColor: theme.surface.border, color: theme.text.title}]}
              value={paymentInfo}
              onChangeText={setPaymentInfo}
              placeholder="Bank details, payment instructions..."
              placeholderTextColor={isDark ? theme.text.placeholder : '#94a3b8'}
              multiline
            />
          </Animated.View>
        </ScrollView>

        {/* ─── Sticky action bar: pinned total + primary, always visible ─── */}
        <View
          style={[
            st.stickyBar,
            {
              // The home-indicator inset is dead space while the keyboard
              // covers it, and it pushed this bar up behind the keyboard.
              paddingBottom: keyboardVisible ? 10 : (insets.bottom || 12) + 4,
              backgroundColor: isDark ? theme.surface.card : '#fff',
              borderTopColor: isDark ? theme.surface.border : UI.surface.divider,
            },
          ]}
        >
          <View style={st.stickyTopRow}>
            <View>
              <Text style={[st.stickyTotalLabel, isDark && {color: theme.text.muted}]}>Total</Text>
              <Text style={[st.stickyTotalValue, tabular, isDark && {color: theme.text.title}]}>{fmtCurrency(total)}</Text>
            </View>
            <TouchableOpacity
              style={st.stickyPrimary}
              onPress={handleSaveAndEmail}
              disabled={emailing || generating || saving}
              activeOpacity={0.85}
            >
              {emailing ? (
                <ActivityIndicator color={DS.accentText} />
              ) : (
                <>
                  <Ionicons name="mail-outline" size={20} color={DS.accentText} />
                  <Text style={st.stickyPrimaryText}>Save & Send</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={st.stickySecondaryRow}>
            <TouchableOpacity style={st.stickySecondary} onPress={handlePreviewPdf} disabled={saving || generating || emailing} activeOpacity={0.85}>
              <Ionicons name="eye-outline" size={16} color={DS.secondaryText} />
              <Text style={st.stickySecondaryText}>Preview</Text>
            </TouchableOpacity>
            <TouchableOpacity style={st.stickySecondary} onPress={handleSaveDraft} disabled={saving || generating || emailing} activeOpacity={0.85}>
              {saving ? (
                <ActivityIndicator color={DS.secondaryText} size="small" />
              ) : (
                <>
                  <Ionicons name="document-outline" size={16} color={DS.secondaryText} />
                  <Text style={st.stickySecondaryText} numberOfLines={1}>Save</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={st.stickySecondary} onPress={handleSaveAndGenerate} disabled={generating || saving || emailing} activeOpacity={0.85}>
              {generating ? (
                <ActivityIndicator color={DS.secondaryText} size="small" />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={16} color={DS.secondaryText} />
                  <Text style={st.stickySecondaryText}>PDF</Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={st.stickySecondary} onPress={handleSharePdf} disabled={viewingPdf} activeOpacity={0.85}>
              <Ionicons name="share-outline" size={16} color={DS.secondaryText} />
              <Text style={st.stickySecondaryText}>Share</Text>
            </TouchableOpacity>
          </View>
        </View>
      </LinearGradient>
      <ConfettiBurst trigger={confetti} />
    </KeyboardAvoidingView>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────

const st = StyleSheet.create({
  container: {flex: 1, paddingHorizontal: 16},
  center: {flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: UI.surface.base},

  // Header
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {flex: 1, marginLeft: 12},
  screenTitle: {fontFamily: 'ClashDisplay-Semibold', fontSize: 22, color: UI.text.title},
  screenSubtitle: {fontSize: 13, color: UI.text.muted, marginTop: 2},

  // Glass card
  card: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    padding: 16,
    borderRadius: 18,
    marginBottom: 12,
    shadowColor: UI.text.muted,
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
  },
  cardIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(245,158,11,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardTitle: {fontSize: 15, fontWeight: '700', color: UI.text.bodyLight},

  // Labels & inputs
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: UI.text.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  input: {
    backgroundColor:
      Platform.OS === 'ios' ? 'rgba(248,250,252,0.8)' : UI.surface.base,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: UI.surface.divider,
    fontSize: 15,
    color: UI.text.title,
    marginBottom: 8,
  },
  row: {flexDirection: 'row'},

  // Ref badge
  refRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(99,102,241,0.06)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginTop: 4,
  },
  refLabel: {fontSize: 12, fontWeight: '600', color: UI.text.muted},
  refValue: {fontSize: 14, fontWeight: '700', color: UI.brand.primary},

  // Prefill
  prefillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(16,185,129,0.08)',
    padding: 12,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
  },
  prefillIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(16,185,129,0.15)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  prefillText: {fontSize: 13, fontWeight: '600', color: UI.brand.success},
  editPrefillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    marginBottom: 12,
  },
  editPrefillText: {fontSize: 13, fontWeight: '600', color: UI.brand.primary},

  // Section header
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 8,
  },
  sectionLeft: {flexDirection: 'row', alignItems: 'center', gap: 8},
  sectionTitle: {fontSize: 15, fontWeight: '700', color: UI.text.bodyLight},
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(99,102,241,0.08)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: {fontSize: 13, fontWeight: '700', color: UI.brand.primary},

  // Line item card
  lineCard: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    padding: 14,
    borderRadius: 16,
    marginBottom: 8,
    shadowColor: UI.text.muted,
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  lineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lineBadge: {
    backgroundColor: 'rgba(99,102,241,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  lineBadgeText: {fontSize: 11, fontWeight: '800', color: UI.brand.primary},
  lineTotal: {
    flex: 1,
    textAlign: 'right',
    fontSize: 15,
    fontWeight: '700',
    color: UI.text.bodyLight,
    marginRight: 8,
  },
  lineRemove: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: 'rgba(239,68,68,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Totals card
  totalsCard: {
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    borderRadius: 18,
    marginBottom: 12,
    flexDirection: 'row',
    overflow: 'hidden',
    shadowColor: UI.text.muted,
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  totalsAccent: {width: 5},
  totalsBody: {flex: 1, padding: 16},
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  totalLabel: {fontSize: 15, fontWeight: '600', color: UI.text.muted},
  totalValue: {fontSize: 16, fontWeight: '700', color: UI.text.bodyLight},
  totalDivider: {
    height: 2,
    backgroundColor: UI.surface.divider,
    borderRadius: 1,
    marginVertical: 8,
  },
  grandTotalLabel: {fontSize: 18, fontWeight: '800', color: UI.text.title},
  grandTotalValue: {fontSize: 22, fontWeight: '800', color: UI.text.title},

  // Actions
  actions: {marginTop: 8, gap: 10},
  draftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: GLASS_BG,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    padding: 16,
    borderRadius: 14,
  },
  draftBtnText: {color: UI.text.muted, fontWeight: '700', fontSize: 16},
  generateWrap: {borderRadius: 14, overflow: 'hidden'},
  generateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  generateBtnText: {color: UI.text.white, fontWeight: '700', fontSize: 16},

  // Sticky action bar (pinned total + 3-tier buttons)
  stickyBar: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  stickyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  stickyTotalLabel: {fontSize: 11, fontWeight: '800', color: UI.text.muted, textTransform: 'uppercase', letterSpacing: 0.5},
  stickyTotalValue: {fontSize: 22, fontWeight: '800', color: UI.text.title, marginTop: 2},
  // Primary: solid blue
  stickyPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: DS.radius,
    backgroundColor: DS.accent,
    maxWidth: '62%',
  },
  stickyPrimaryText: {color: DS.accentText, fontWeight: '800', fontSize: 16},
  // Secondary: dark grey fill, white text, no border
  stickySecondaryRow: {flexDirection: 'row', gap: 8},
  stickySecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: DS.radius,
    backgroundColor: DS.secondaryBg,
  },
  stickySecondaryText: {color: DS.secondaryText, fontWeight: '700', fontSize: 14},
});
