// ============================================
// FILE: src/services/DocumentGenerator.ts
// (Formerly InvoiceGenerator.ts)
// ============================================

import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { supabase } from '../config/supabase';
import { escapeHtml } from '../utils/escapeHtml';
import { computeDocumentTotals } from '../utils/documentTotals';
import { hasRichMarkup, richTextToPlain, sanitizeRichText } from '../utils/sanitizeRichText';
import { getSignedUrl, uploadDocPdfAndGetUrl } from './storage';

export type DocumentType = 'invoice' | 'quote';

export interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  vatPercent: number;
}

export interface DocumentData {
  type: DocumentType; // ✅ NEW: Toggle between Invoice and Quote
  number: number;     // Invoice # or Quote #
  reference?: string;
  date: string;

  // For Invoice: "Due Date", For Quote: "Valid Until"
  expiryDate: string;
  status: string;

  // Billing (Granular)
  customerName: string;
  customerCompany?: string;
  customerAddress1: string;
  customerAddress2?: string;
  customerCity: string;
  customerPostcode: string;

  customerEmail?: string;
  customerPhone?: string;

  // Job Site (Granular)
  jobAddress1: string;
  jobAddress2?: string;
  jobCity: string;
  jobPostcode: string;

  jobDate?: string;

  items: LineItem[];
  discountPercent: number;
  partialPayment: number;

  notes?: string;
  paymentInfo?: string; // For Invoices: Bank Details. For Quotes: Scope/Exclusions.
}

interface CompanyInfo {
  name: string;
  email: string;
  phone: string;
  address: string;
  logoUrl?: string;
  signatureBase64?: string;
  invoiceTerms?: string;
  quoteTerms?: string; // ✅ NEW: Specific terms for quotes
  gasSafeNumber?: string;
  gasLicenceNumber?: string;
}

async function getCompanyInfo(companyId: string): Promise<CompanyInfo> {
  const { data } = await supabase.from('companies').select('*').eq('id', companyId).single();
  const s = data?.settings || {};
  // Resolve private storage ref to signed URL
  const resolvedLogo = data?.logo_url ? await getSignedUrl(data.logo_url) : undefined;

  // Get current user's gas safe + licence from company settings
  let gasSafeNumber = '';
  let gasLicenceNumber = '';
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id && s.userDetailsById?.[user.id]) {
      const ud = s.userDetailsById[user.id];
      gasSafeNumber = ud.gasSafeRegisterNumber || '';
      gasLicenceNumber = ud.gasLicenceNumber || '';
    }
  } catch { /* ignore */ }

  return {
    name: data?.name || 'Your Company',
    email: data?.email || '',
    phone: data?.phone || '',
    address: data?.address || '',
    logoUrl: resolvedLogo,
    signatureBase64: s.signatureBase64 || null,
    invoiceTerms: s.invoiceTerms || '',
    quoteTerms: s.quoteTerms || '',
    gasSafeNumber,
    gasLicenceNumber,
  };
}

// ─── Shared HTML builder ─────────────────────────────────────────

/**
 * Address lines for a document, without the repeats or the blanks.
 *
 * Two faults this fixes, both on every invoice a customer receives:
 *
 *  * Engineers routinely name a customer after the property — "8 Mill Lane" —
 *    and Bill To printed the name, then the first address line
 *    unconditionally, so the street appeared twice, one under the other.
 *  * City and postcode printed unconditionally too, so a customer with no
 *    city on file got a blank line in the middle of their address.
 *
 * A line equal to one already shown is dropped, compared without case or
 * spacing, which also catches a city typed into the name.
 */
function addressLines(parts: (string | undefined | null)[], exclude?: string): string {
  const seen = new Set<string>();
  const key = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

  if (exclude && exclude.trim()) seen.add(key(exclude));

  return parts
    .map(part => (part ?? '').trim())
    .filter(part => {
      if (!part) return false;
      const k = key(part);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map(part => `<div class="addr-text">${escapeHtml(part)}</div>`)
    .join('\n      ');
}

function buildDocumentHtml(data: DocumentData, company: CompanyInfo): string {
  const isQuote = data.type === 'quote';

  // --- Calculations ---
  // Shared with the create screens via computeDocumentTotals. These used to be
  // two separate implementations that disagreed about VAT, so the PDF and the
  // stored `documents.total` were different numbers.
  const { subtotal, discountAmount, vat: adjustedVat, balanceDue } =
    computeDocumentTotals({
      items: data.items,
      discountPercent: data.discountPercent,
      partialPayment: data.partialPayment,
    });

  const lineRows = data.items.map((item) => {
    const totalExVat = item.quantity * item.unitPrice;
    return { ...item, totalExVat, vatAmount: totalExVat * (item.vatPercent / 100) };
  });

  // --- Labels ---
  const title = isQuote ? 'QUOTE' : 'INVOICE';
  const numberLabel = isQuote ? 'Quote #:' : 'Invoice #:';
  const dateLabel = isQuote ? 'Date Issued:' : 'Invoice Date:';
  const expiryLabel = isQuote ? 'Valid Until:' : 'Due Date:';
  const totalLabel = isQuote ? 'Total Estimate' : 'Amount Due';
  const footerTitle = isQuote ? 'Acceptance' : 'Payment Instructions';
  const termsText = isQuote
    ? (company.quoteTerms || 'This quote is valid for 30 days. Sign above to accept.')
    : (company.invoiceTerms || 'Payment due on receipt.');

  /** Escape user values for safe HTML interpolation */
  const esc = (v: unknown): string => escapeHtml(v);

  /**
   * Render a line-item description.
   *
   * Descriptions come from the rich-text editor, so they can carry whatever
   * markup the user pasted in from another app. Everything goes through
   * sanitizeRichText, which strips every attribute and keeps only semantic
   * tags — the stylesheet below is then the sole authority on how the text
   * looks.
   *
   * Plain and rich descriptions render at the same weight. Previously plain
   * text was wrapped in `.bold` while anything containing a tag was passed
   * through untouched, so two items typed the same way could come out
   * differently depending on whether the editor happened to emit a `<div>`.
   */
  const renderDesc = (desc: string): string => {
    if (!desc) return '';
    if (!hasRichMarkup(desc)) {
      const plain = richTextToPlain(desc);
      return plain ? esc(plain) : '';
    }
    return sanitizeRichText(desc);
  };

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  @page { margin: 0; size: A4; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
    color: #334155; font-size: 11px; line-height: 1.3; margin: 0;
    padding: 20mm; padding-bottom: 20mm; -webkit-print-color-adjust: exact;
  }
  .row { display: flex; flex-direction: row; justify-content: space-between; gap: 20px; }
  .col { flex: 1; }
  .text-right { text-align: right; }
  .bold { font-weight: 700; color: #0f172a; }

  /* HEADER */
  .header { margin-bottom: 30px; display: flex; justify-content: space-between; align-items: flex-start; }
  .company-logo { height: 60px; width: auto; object-fit: contain; margin-bottom: 8px; display: block; }
  .company-title { font-size: 16px; font-weight: 800; color: #0f172a; text-transform: uppercase; margin-bottom: 4px; }
  .company-text { font-size: 10px; color: #475569; display: block; margin-bottom: 1px; }

  .doc-title { font-size: 24px; font-weight: 800; color: #cbd5e1; text-align: right; margin-bottom: 10px; letter-spacing: 2px; }
  .meta-row { display: flex; justify-content: flex-end; gap: 12px; margin-bottom: 3px; }
  .meta-label { font-weight: 600; color: #64748b; font-size: 10px; }
  .meta-val { font-weight: 700; color: #0f172a; font-size: 10px; min-width: 70px; text-align: right; }

  /* ADDRESS GRID */
  .address-grid { display: flex; gap: 30px; margin-bottom: 25px; padding-bottom: 15px; border-bottom: 1px solid #f1f5f9; }
  .addr-box { flex: 1; }
  .addr-header { font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase; margin-bottom: 6px; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
  .addr-name { font-size: 12px; font-weight: 700; color: #0f172a; margin-bottom: 2px; }
  .addr-text { font-size: 11px; color: #334155; display: block; margin-bottom: 1px; }

  /* TABLE */
  table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { background: #f8fafc; color: #64748b; font-weight: 700; font-size: 9px; text-transform: uppercase; padding: 8px; text-align: left; border-bottom: 1px solid #e2e8f0; }
  td { padding: 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; font-size: 10px; }
  .col-desc { width: 45%; }
  /* Descriptions render in one type style, whatever the editor or a paste from
     another app left behind. sanitizeRichText already strips every attribute;
     this is the second line of defence so face / size / colour can never vary
     between line items. Only weight, slant, underline and list structure move. */
  .col-desc, .col-desc * {
    font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif !important;
    font-size: 11px !important;
    line-height: 1.3 !important;
    color: #334155 !important;
    background: transparent !important;
    letter-spacing: normal !important;
    text-transform: none !important;
    text-align: left !important;
  }
  .col-desc * { font-weight: inherit; font-style: inherit; }
  .col-desc p, .col-desc div { margin: 0; }
  .col-desc ul, .col-desc ol { padding-left: 16px; margin: 2px 0; }
  .col-desc li { margin-bottom: 1px; }
  .col-desc b, .col-desc strong { font-weight: 700 !important; color: #0f172a !important; }
  .col-desc i, .col-desc em { font-style: italic !important; }
  .col-desc u { text-decoration: underline !important; }
  .col-num { text-align: right; white-space: nowrap; }

  /* TOTALS */
  .totals-container { display: flex; justify-content: flex-end; margin-top: 10px; page-break-inside: avoid; }
  .totals-table { width: 220px; }
  .t-row { display: flex; justify-content: space-between; padding: 2px 0; font-size: 10px; }
  .t-label { color: #64748b; }
  .t-val { color: #0f172a; font-weight: 600; }
  .t-grand { border-top: 2px solid #0f172a; margin-top: 6px; padding-top: 6px; }
  .t-grand .t-label { font-size: 12px; font-weight: 700; color: #0f172a; }
  .t-grand .t-val { font-size: 14px; font-weight: 800; color: #0f172a; }

  /* NOTES */
  .notes-box { margin-top: 20px; padding: 10px; background: #fffbeb; border: 1px dashed #e2e8f0; border-radius: 4px; page-break-inside: avoid; }
  .notes-title { font-size: 9px; font-weight: 700; color: #b45309; text-transform: uppercase; margin-bottom: 2px; }
  .notes-content { font-size: 10px; color: #334155; }

  /* FOOTER */
  .footer { margin-top: 30px; border-top: 1px solid #0f172a; padding-top: 10px; display: flex; justify-content: space-between; gap: 20px; page-break-inside: avoid; }
  .left-box { flex: 1; font-size: 9px; line-height: 1.4; color: #475569; }
  .box-title { font-weight: 700; font-size: 9px; color: #0f172a; text-transform: uppercase; margin-bottom: 3px; }

  .sig-box { width: 140px; text-align: right; display: flex; flex-direction: column; justify-content: flex-end; }
  .sig-img { height: 35px; width: auto; object-fit: contain; align-self: flex-end; margin-bottom: 2px; }
  .sig-line { border-top: 1px solid #cbd5e1; font-size: 8px; color: #94a3b8; padding-top: 2px; text-transform: uppercase; text-align: center; }
  .terms { margin-top: 15px; text-align: center; font-size: 8px; color: #94a3b8; }
</style>
</head>
<body>

  <div class="header">
    <div class="col">
      ${company.logoUrl ? `<img src="${company.logoUrl}" class="company-logo" />` : `<div class="company-title">${esc(company.name)}</div>`}
      <div class="company-text">${esc(company.address.replace(/\n/g, ', '))}</div>
      <div class="company-text">${esc(company.phone)}</div>
      <div class="company-text">${esc(company.email)}</div>
      ${company.gasSafeNumber ? `<div class="company-text" style="margin-top:4px;"><span style="font-weight:600; color:#0f172a;">Gas Safe Reg:</span> ${esc(company.gasSafeNumber)}</div>` : ''}
      ${company.gasLicenceNumber ? `<div class="company-text"><span style="font-weight:600; color:#0f172a;">Licence No:</span> ${esc(company.gasLicenceNumber)}</div>` : ''}
    </div>
    <div class="col">
      <div class="doc-title">${title}</div>
      <div class="meta-row"><span class="meta-label">${numberLabel}</span><span class="meta-val">#${String(data.number).padStart(4, '0')}</span></div>
      <div class="meta-row"><span class="meta-label">${dateLabel}</span><span class="meta-val">${esc(data.date)}</span></div>
      <div class="meta-row"><span class="meta-label">${expiryLabel}</span><span class="meta-val">${esc(data.expiryDate)}</span></div>
      ${data.reference ? `<div class="meta-row"><span class="meta-label">Reference:</span><span class="meta-val">${esc(data.reference)}</span></div>` : ''}
    </div>
  </div>

  <div class="address-grid">
    <div class="addr-box">
      <div class="addr-header">Bill To</div>
      <div class="addr-name">${esc(data.customerName)}</div>
      ${addressLines([
        data.customerCompany,
        data.customerAddress1,
        data.customerAddress2,
        data.customerCity,
        data.customerPostcode,
      ], data.customerName)}
      ${data.customerPhone ? `<div class="addr-text" style="margin-top:4px;">${esc(data.customerPhone)}</div>` : ''}
      ${data.customerEmail ? `<div class="addr-text">${esc(data.customerEmail)}</div>` : ''}
    </div>
    <div class="addr-box text-right">
      <div class="addr-header" style="border-color:transparent;">Property &amp; Tenant</div>
      ${addressLines([data.jobAddress1, data.jobAddress2, data.jobCity, data.jobPostcode])}
      ${data.jobDate ? `<div class="addr-text" style="margin-top:4px; font-weight:600;">Job Date: ${esc(data.jobDate)}</div>` : ''}
    </div>
  </div>

  <table>
    <thead><tr><th class="col-desc">Description</th><th class="col-num">Qty</th><th class="col-num">Price</th><th class="col-num">VAT</th><th class="col-num">Total</th></tr></thead>
    <tbody>
      ${lineRows.map(row => `<tr><td class="col-desc">${renderDesc(row.description)}</td><td class="col-num">${row.quantity}</td><td class="col-num">£${row.unitPrice.toFixed(2)}</td><td class="col-num">${row.vatPercent}%</td><td class="col-num">£${row.totalExVat.toFixed(2)}</td></tr>`).join('')}
    </tbody>
  </table>

  <div class="totals-container">
    <div class="totals-table">
      <div class="t-row"><span class="t-label">Subtotal</span><span class="t-val">£${subtotal.toFixed(2)}</span></div>
      ${data.discountPercent > 0 ? `<div class="t-row"><span class="t-label">Discount (${data.discountPercent}%)</span><span class="t-val">-£${discountAmount.toFixed(2)}</span></div>` : ''}
      <div class="t-row"><span class="t-label">Total VAT</span><span class="t-val">£${adjustedVat.toFixed(2)}</span></div>
      <div class="t-row t-grand"><span class="t-label">${totalLabel}</span><span class="t-val">£${balanceDue.toFixed(2)}</span></div>
    </div>
  </div>

  ${data.notes ? `<div class="notes-box"><div class="notes-title">Job Notes</div><div class="notes-content">${esc(data.notes).replace(/\n/g, '<br/>')}</div></div>` : ''}

  <div class="footer">
    <div class="left-box">
      <div class="box-title">${footerTitle}</div>
      ${isQuote
        ? `<div style="height:30px; border-bottom:1px dashed #cbd5e1; width:200px; margin-top:15px;"></div><div style="font-size:8px; color:#94a3b8; margin-top:4px;">Customer Signature</div>`
        : `<div style="white-space: pre-wrap;">${esc(data.paymentInfo || 'Please update bank details in Settings.')}</div>`
      }
    </div>
    <div class="sig-box">
      ${company.signatureBase64 ? `<img src="${company.signatureBase64}" class="sig-img" />` : '<div style="height:35px;"></div>'}
      <div class="sig-line">Authorised Signature</div>
    </div>
  </div>
  <div class="terms">${esc(termsText)}</div>
</body>
</html>
  `;
}

// ─── Public API ──────────────────────────────────────────────────

export async function generateDocument(data: DocumentData, companyId: string, mode: 'share' | 'save' | 'preview' = 'share'): Promise<void> {
  const company = await getCompanyInfo(companyId);
  const html = buildDocumentHtml(data, company);
  const ref = data.reference || String(data.number).padStart(4, '0');
  const typeLabel = data.type === 'quote' ? 'Quote' : 'Invoice';
  const title = `${typeLabel.toUpperCase()} #${ref}`;
  const fileName = `${typeLabel}-${ref}.pdf`;

  // 'preview' / 'save' both open a local, on-device render (native print
  // preview) with no upload — used to eyeball the document before saving.
  if (mode === 'save' || mode === 'preview') {
    await Print.printAsync({ html });
    return;
  }

  if (!(await Sharing.isAvailableAsync())) {
    alert("Sharing is not available on this device");
    return;
  }

  const { uri } = await Print.printToFileAsync({ html, base64: false });

  // Rename to descriptive filename
  const dir = uri.substring(0, uri.lastIndexOf('/') + 1);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const newUri = `${dir}${safeName}`;
  await LegacyFileSystem.moveAsync({ from: uri, to: newUri });

  const shareOptions = {
    mimeType: 'application/pdf',
    dialogTitle: title,
    UTI: 'com.adobe.pdf',
  } as const;

  if (Platform.OS === 'ios') {
    void Sharing.shareAsync(newUri, shareOptions).catch((err) => {
      console.warn('Document share dismissed/failed on iOS:', err);
    });
    return;
  }

  await Sharing.shareAsync(newUri, shareOptions);
}

/**
 * Generate an invoice/quote PDF and return its base64.
 * Used for email attachments.
 */
export async function generateDocumentBase64(data: DocumentData, companyId: string): Promise<string> {
  const company = await getCompanyInfo(companyId);
  const html = buildDocumentHtml(data, company);
  const result = await Print.printToFileAsync({ html, base64: true });
  if (!result.base64) throw new Error('Failed to generate document PDF');
  return result.base64;
}

/**
 * Generate an invoice/quote PDF and upload it to Supabase Storage (doc-pdfs bucket).
 * Returns a 1-hour signed URL for viewing the PDF in-app.
 */
export async function generateDocumentUrl(data: DocumentData, companyId: string): Promise<string> {
  const company = await getCompanyInfo(companyId);
  const html = buildDocumentHtml(data, company);

  const result = await Print.printToFileAsync({ html, base64: true });
  const base64 = result.base64;
  if (!base64) throw new Error('Failed to generate document PDF');

  const docRef = `${data.type}-${String(data.number).padStart(4, '0')}`;
  return uploadDocPdfAndGetUrl(base64, companyId, docRef);
}
