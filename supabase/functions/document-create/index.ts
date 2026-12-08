// supabase/functions/document-create/index.ts
//
// Raise an invoice or quote from outside the app.
//
// Built for an agent — Muse, in practice — but it is the same operation the
// portal and the app perform, so it is deliberately not an "agent API": it
// writes exactly the row those two write, using the same reference counters and
// the same arithmetic. A document created here is indistinguishable from one
// typed on a phone, and the app can open and edit it.
//
// Design notes that matter for a caller that cannot see a screen:
//
//  * The customer may be given by id OR by name. An agent told "invoice Mrs
//    Patel" has a name, not a UUID. A name that matches more than one customer
//    is refused with the candidates listed, rather than guessing — invoicing
//    the wrong person is not a recoverable mistake.
//  * dry_run returns exactly what would be written, including the resolved
//    customer and the computed total, so a caller can confirm before
//    committing.
//  * Every refusal explains what to send instead. An agent cannot infer intent
//    from a 400.
//  * Totals are computed server-side from the line items. A caller cannot set
//    the total, so it can never disagree with the lines.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { computeDocumentTotals } from '../_shared/documentTotals.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface LineItemInput {
  description?: unknown;
  quantity?: unknown;
  unitPrice?: unknown;
  vatPercent?: unknown;
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/** "1 August 2026", the format the app stores and the PDF prints. */
function formatHumanDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

Deno.serve(async (req) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') {
    return json({ error: 'Use POST.', hint: 'POST a JSON body to this endpoint.' }, 405);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json({
      error: 'Missing authorization.',
      hint: 'Send Authorization: Bearer <access token> for the GasPilot account raising the document.',
    }, 401);
  }

  const userClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: auth, error: authError } = await userClient.auth.getUser();
  if (authError || !auth?.user) {
    return json({ error: 'That token is not valid or has expired.' }, 401);
  }
  const userId = auth.user.id;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON.' }, 400);
  }

  try {
    // ── Who is raising it ──
    const { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('id, company_id, subscription_tier, subscription_expires_at, trial_ends_at')
      .eq('id', userId)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);
    if (!profile?.company_id) {
      return json({ error: 'That account has no company, so it cannot raise documents.' }, 403);
    }

    // Invoicing is a Pro feature in the app; the same must hold here, or this
    // endpoint would be a way around the paywall.
    const now = Date.now();
    const live = (value: string | null) => !value || new Date(value).getTime() > now;
    const isPro = (profile.subscription_tier === 'pro' && live(profile.subscription_expires_at))
      || (!!profile.trial_ends_at && new Date(profile.trial_ends_at).getTime() > now);
    if (!isPro) {
      return json({
        error: 'Invoices and quotes are a GasPilot Pro feature.',
        hint: 'Upgrade in the app under Settings → Subscription.',
      }, 403);
    }

    // ── What kind ──
    const rawType = String(body.type ?? 'invoice').toLowerCase();
    if (rawType !== 'invoice' && rawType !== 'quote') {
      return json({ error: 'type must be "invoice" or "quote".' }, 400);
    }
    const isQuote = rawType === 'quote';

    // ── Line items ──
    const rawItems = Array.isArray(body.items) ? body.items as LineItemInput[] : [];
    const items = rawItems
      .filter(item => String(item?.description ?? '').trim() !== '')
      .map(item => ({
        description: String(item.description).trim(),
        quantity: num(item.quantity, 1),
        unitPrice: num(item.unitPrice, 0),
        vatPercent: num(item.vatPercent, 0),
      }));

    if (items.length === 0) {
      return json({
        error: 'At least one line item with a description is required.',
        hint: 'items: [{ description, quantity, unitPrice, vatPercent }]',
      }, 400);
    }

    // ── Which customer ──
    const customerId = typeof body.customer_id === 'string' ? body.customer_id.trim() : '';
    const customerName = typeof body.customer_name === 'string' ? body.customer_name.trim() : '';

    if (!customerId && !customerName) {
      return json({
        error: 'A customer is required.',
        hint: 'Send customer_id, or customer_name to match one by name.',
      }, 400);
    }

    const customerSelect =
      'id, name, company_name, email, phone, address_line_1, address_line_2, city, region, postal_code, address';

    let customer: Record<string, any> | null = null;

    if (customerId) {
      const { data } = await userClient
        .from('customers').select(customerSelect)
        .eq('company_id', profile.company_id).eq('id', customerId).maybeSingle();
      if (!data) {
        return json({ error: `No customer with id ${customerId} on this account.` }, 404);
      }
      customer = data;
    } else {
      const { data: matches } = await userClient
        .from('customers').select(customerSelect)
        .eq('company_id', profile.company_id)
        .or(`name.ilike.%${customerName}%,company_name.ilike.%${customerName}%`)
        .limit(10);

      const found = matches ?? [];
      if (found.length === 0) {
        return json({
          error: `No customer matching "${customerName}".`,
          hint: 'Check the spelling, or create the customer first.',
        }, 404);
      }
      // An exact match wins over several partial ones — "Patel" should not be
      // ambiguous just because "Patel & Sons" also exists.
      const exact = found.filter(c =>
        String(c.name ?? '').toLowerCase() === customerName.toLowerCase()
        || String(c.company_name ?? '').toLowerCase() === customerName.toLowerCase());

      if (exact.length === 1) {
        customer = exact[0];
      } else if (found.length === 1) {
        customer = found[0];
      } else {
        return json({
          error: `"${customerName}" matches ${found.length} customers, so nothing was created.`,
          hint: 'Send customer_id for the one you mean.',
          candidates: found.map(c => ({
            customer_id: c.id, name: c.name, company_name: c.company_name, city: c.city,
          })),
        }, 409);
      }
    }

    // ── The document ──
    const totals = computeDocumentTotals({
      items,
      discountPercent: num(body.discount_percent, 0),
    });

    const issueDate = typeof body.issue_date === 'string' && body.issue_date.trim()
      ? body.issue_date.trim()
      : formatHumanDate(new Date());

    const combinedAddress = [
      customer.address_line_1, customer.address_line_2,
      customer.city, customer.region, customer.postal_code,
    ].filter(Boolean).join(', ');

    // The snapshot the app writes, so the app's load path restores it
    // correctly — billing mirrors included.
    const snapshot = {
      name: String(customer.name ?? customer.company_name ?? '').trim(),
      company_name: String(customer.company_name ?? '').trim(),
      address_line_1: String(customer.address_line_1 ?? '').trim(),
      address_line_2: String(customer.address_line_2 ?? '').trim(),
      city: String(customer.city ?? '').trim(),
      region: String(customer.region ?? '').trim(),
      postal_code: String(customer.postal_code ?? '').trim().toUpperCase(),
      phone: String(customer.phone ?? '').trim(),
      email: String(customer.email ?? '').trim(),
      site_contact_name: '',
      site_contact_email: '',
      billing_address_line_1: String(customer.address_line_1 ?? '').trim(),
      billing_address_line_2: String(customer.address_line_2 ?? '').trim(),
      billing_city: String(customer.city ?? '').trim(),
      billing_postal_code: String(customer.postal_code ?? '').trim().toUpperCase(),
      address: combinedAddress || String(customer.address ?? '') || 'No address provided',
    };

    // Payment instructions default to the company's saved bank details, as the
    // app does, so an agent need not know them.
    let paymentInfo = typeof body.payment_info === 'string' ? body.payment_info : null;
    if (paymentInfo === null) {
      const { data: company } = await userClient
        .from('companies').select('settings').eq('id', profile.company_id).maybeSingle();
      paymentInfo = company?.settings?.invoiceNotes ?? null;
    }

    if (body.dry_run === true) {
      return json({
        ok: true,
        dry_run: true,
        would_create: {
          type: rawType,
          customer: { customer_id: customer.id, name: snapshot.name },
          items,
          subtotal: totals.subtotal,
          vat: totals.vat,
          discount: totals.discountAmount,
          total: totals.grandTotal,
          issue_date: issueDate,
          due_date: typeof body.due_date === 'string' ? body.due_date : null,
        },
      });
    }

    // Reserved only now, so a dry run or a rejected request never burns a
    // number.
    const rpc = isQuote ? 'get_next_quote_reference' : 'get_next_invoice_reference';
    const { data: reference, error: refError } = await userClient
      .rpc(rpc, { reserve: true, p_company_id: profile.company_id });
    if (refError || typeof reference !== 'string') {
      return json({ error: `Could not reserve a reference: ${refError?.message ?? 'unknown'}` }, 500);
    }

    const payload = {
      company_id: profile.company_id,
      user_id: userId,
      type: rawType,
      number: parseInt(String(reference).replace(/\D/g, ''), 10) || 1,
      reference,
      issue_date: issueDate,
      expiry_date: typeof body.due_date === 'string' && body.due_date.trim() ? body.due_date.trim() : null,
      status: typeof body.status === 'string' && body.status.trim()
        ? body.status.trim()
        : (isQuote ? 'Sent' : 'Unpaid'),
      customer_id: customer.id,
      customer_snapshot: snapshot,
      job_id: null,
      job_address: {
        same_as_billing: true,
        address_line_1: customer.address_line_1 ?? null,
        address_line_2: customer.address_line_2 ?? null,
        city: customer.city ?? null,
        postcode: customer.postal_code ?? null,
      },
      items,
      subtotal: totals.subtotal,
      discount_percent: num(body.discount_percent, 0),
      total: totals.grandTotal,
      notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null,
      payment_info: paymentInfo,
      sync_to_xero: false,
    };

    const { data: created, error: insertError } = await userClient
      .from('documents').insert(payload).select('id, reference, type, total, status').single();

    if (insertError) throw new Error(insertError.message);

    console.log('[document-create]', JSON.stringify({
      by: userId, document: created?.id, reference, total: totals.grandTotal,
    }));

    return json({
      ok: true,
      document: {
        id: created.id,
        reference: created.reference,
        type: created.type,
        status: created.status,
        total: totals.grandTotal,
        subtotal: totals.subtotal,
        vat: totals.vat,
        customer: { customer_id: customer.id, name: snapshot.name },
        // So a caller can show or open the result without constructing a URL.
        view_url: `https://gaspilotapp.com/app/documents/${created.id}`,
      },
    }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Something went wrong';
    console.error('[document-create] failed', message);
    return json({ error: message }, 500);
  }
});
