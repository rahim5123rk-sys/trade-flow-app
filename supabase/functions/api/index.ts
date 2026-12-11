// The GasPilot API.
//
// One function, path-routed, so there is a single base URL to configure and a
// single place where auth and error shape are decided. Built for an assistant
// to drive, which changes a few things from a conventional REST API:
//
//  * Every refusal carries a `hint` saying what to send instead. A model
//    cannot infer intent from a bare 400, and the person reading its output is
//    an engineer who did not write the integration.
//  * A customer can be named instead of identified. "Invoice Mrs Patel" is the
//    actual instruction; a UUID is not available. An ambiguous name is refused
//    with the candidates rather than guessed.
//  * Writes accept dry_run, returning exactly what would be written. An
//    assistant can confirm before committing, which is the difference between
//    a helpful assistant and an expensive one.
//  * Money is never accepted as a total, only as line items. The server
//    computes the total with the same function the app and the PDF use.
//
// GET  /me                      who the key belongs to, and what it may do
// GET  /customers               ?search=
// POST /customers
// GET  /jobs                    ?from= &to= &status= &search= &limit=
// POST /jobs
// PATCH /jobs/:id
// GET  /documents               ?type= &status= &limit=
// GET  /documents/:id
// POST /documents

import {
  authenticate,
  isAuthFailure,
  requireWrite,
  type ApiCaller,
} from '../_shared/api-auth.ts';
import {appCorsHeadersFor} from '../_shared/app-cors.ts';
import {
  advanceJobNumber,
  buildDocumentPayload,
  buildSnapshot,
  CUSTOMER_COLUMNS,
  defaultPaymentInfo,
  formatHumanDate,
  isProblem,
  normaliseItems,
  num,
  parseScheduledDate,
  resolveWhen,
  reserveJobNumber,
  resolveCustomer,
  text,
  type Problem,
} from '../_shared/api-resources.ts';

const DOCUMENT_COLUMNS =
  'id, type, reference, status, issue_date, expiry_date, total, subtotal, customer_id, customer_snapshot, created_at';
const JOB_COLUMNS =
  'id, reference, title, status, scheduled_date, estimated_duration, price, notes, customer_id, customer_snapshot, assigned_to, created_at';

Deno.serve(async (req) => {
  const cors = appCorsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {...cors, 'Content-Type': 'application/json'},
  });
  const fail = (p: Problem) => json({error: p.error, hint: p.hint, candidates: p.candidates}, p.status);

  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});

  // Everything after the function name, so /functions/v1/api/jobs → /jobs.
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/functions\/v1\/api/, '').replace(/\/+$/, '') || '/';
  const segments = path.split('/').filter(Boolean);

  const caller = await authenticate(req);
  if (isAuthFailure(caller)) return fail(caller);

  let body: Record<string, unknown> = {};
  if (req.method === 'POST' || req.method === 'PATCH') {
    try {
      body = await req.json();
    } catch {
      return fail({status: 400, error: 'Body must be JSON.'});
    }
  }

  const write = () => {
    const refusal = requireWrite(caller);
    return refusal ? fail(refusal) : null;
  };

  try {
    // ── GET /me ──
    if (segments[0] === 'me' && req.method === 'GET') {
      return json(await describeCaller(caller));
    }

    // ── /customers ──
    if (segments[0] === 'customers') {
      if (req.method === 'GET' && segments.length === 1) {
        const search = text(url.searchParams.get('search'));
        let query = caller.db.from('customers').select(CUSTOMER_COLUMNS)
          .eq('company_id', caller.companyId)
          .order('name', {ascending: true})
          .limit(Math.min(num(url.searchParams.get('limit'), 100), 500));
        if (search) query = query.or(`name.ilike.%${search}%,company_name.ilike.%${search}%,postal_code.ilike.%${search}%`);

        const {data, error} = await query;
        if (error) throw new Error(error.message);
        return json({customers: data ?? []});
      }

      if (req.method === 'POST' && segments.length === 1) {
        const refusal = write();
        if (refusal) return refusal;
        return await createCustomer(caller, body, json, fail);
      }
    }

    // ── /jobs ──
    if (segments[0] === 'jobs') {
      if (req.method === 'GET' && segments.length === 1) {
        return await listJobs(caller, url, json);
      }
      if (req.method === 'POST' && segments.length === 1) {
        const refusal = write();
        if (refusal) return refusal;
        return await createJob(caller, body, json, fail);
      }
      if (req.method === 'PATCH' && segments.length === 2) {
        const refusal = write();
        if (refusal) return refusal;
        return await updateJob(caller, segments[1], body, json, fail);
      }
    }

    // ── /documents ──
    if (segments[0] === 'documents') {
      if (req.method === 'GET' && segments.length === 1) {
        return await listDocuments(caller, url, json);
      }
      if (req.method === 'GET' && segments.length === 2) {
        const {data} = await caller.db.from('documents')
          .select(`${DOCUMENT_COLUMNS}, items, discount_percent, notes`)
          .eq('company_id', caller.companyId).eq('id', segments[1]).maybeSingle();
        if (!data) return fail({status: 404, error: 'No document with that id on this account.'});
        return json({document: {...data, view_url: viewUrl(data.id)}});
      }
      if (req.method === 'POST' && segments.length === 1) {
        const refusal = write();
        if (refusal) return refusal;
        return await createDocument(caller, body, json, fail);
      }
    }

    return fail({
      status: 404,
      error: `No endpoint at ${req.method} ${path}.`,
      hint: 'GET /me lists what this key can reach.',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Something went wrong';
    console.error('[api]', req.method, path, message);
    return fail({status: 500, error: message});
  }
});

function viewUrl(id: string): string {
  return `https://gaspilotapp.com/app/documents/${id}`;
}

/**
 * What this key is and what it can do.
 *
 * The first call an assistant should make: it establishes the company name to
 * use in conversation, and whether writes will be refused, before it offers to
 * raise an invoice it cannot actually raise.
 */
async function describeCaller(caller: ApiCaller) {
  const [company, profile] = await Promise.all([
    caller.db.from('companies').select('name').eq('id', caller.companyId).maybeSingle(),
    caller.db.from('profiles').select('display_name, email, role').eq('id', caller.userId).maybeSingle(),
  ]);

  return {
    company: company.data?.name ?? null,
    user: {
      name: profile.data?.display_name ?? null,
      email: profile.data?.email ?? null,
      role: profile.data?.role ?? null,
    },
    scopes: caller.scopes,
    can_write: caller.scopes.includes('write'),
    authenticated_via: caller.via,
    endpoints: [
      'GET /customers', 'POST /customers',
      'GET /jobs', 'POST /jobs', 'PATCH /jobs/:id',
      'GET /documents', 'GET /documents/:id', 'POST /documents',
    ],
  };
}

async function createCustomer(
  caller: ApiCaller,
  body: Record<string, unknown>,
  json: (b: unknown, s?: number) => Response,
  fail: (p: Problem) => Response,
) {
  const name = text(body.name);
  if (!name) {
    return fail({
      status: 400,
      error: 'A customer needs a name.',
      hint: 'Send { name, address_line_1, city, postal_code, email, phone }.',
    });
  }

  const address = [body.address_line_1, body.address_line_2, body.city, body.region, body.postal_code]
    .map(text).filter(Boolean).join(', ');

  const row = {
    company_id: caller.companyId,
    name,
    company_name: text(body.company_name) || null,
    address_line_1: text(body.address_line_1) || null,
    address_line_2: text(body.address_line_2) || null,
    city: text(body.city) || null,
    region: text(body.region) || null,
    postal_code: text(body.postal_code).toUpperCase() || null,
    address: address || 'No address provided',
    email: text(body.email) || null,
    phone: text(body.phone) || null,
  };

  if (body.dry_run === true) return json({ok: true, dry_run: true, would_create: row});

  const {data, error} = await caller.db.from('customers').insert(row)
    .select(CUSTOMER_COLUMNS).single();

  if (error) {
    // A duplicate name is the one failure that happens in practice, and the
    // useful answer is the existing customer rather than a constraint name.
    if (error.code === '23505') {
      const {data: existing} = await caller.db.from('customers').select(CUSTOMER_COLUMNS)
        .eq('company_id', caller.companyId).ilike('name', name).maybeSingle();
      return fail({
        status: 409,
        error: `A customer called "${name}" already exists.`,
        hint: existing ? `Use customer_id ${existing.id}.` : 'Use a different name.',
        candidates: existing ? [existing] : undefined,
      });
    }
    throw new Error(error.message);
  }

  return json({ok: true, customer: data}, 201);
}

async function listJobs(caller: ApiCaller, url: URL, json: (b: unknown, s?: number) => Response) {
  const from = parseScheduledDate(url.searchParams.get('from'));
  const to = parseScheduledDate(url.searchParams.get('to'));
  const status = text(url.searchParams.get('status'));
  const search = text(url.searchParams.get('search'));

  let query = caller.db.from('jobs').select(JOB_COLUMNS)
    .eq('company_id', caller.companyId)
    .order('scheduled_date', {ascending: true})
    .limit(Math.min(num(url.searchParams.get('limit'), 100), 500));

  // scheduled_date is epoch milliseconds, so the range is numeric.
  if (from !== null) query = query.gte('scheduled_date', from);
  if (to !== null) query = query.lte('scheduled_date', to);
  if (status) query = query.eq('status', status);
  if (search) query = query.or(`title.ilike.%${search}%,reference.ilike.%${search}%`);

  const {data, error} = await query;
  if (error) throw new Error(error.message);

  return json({
    jobs: (data ?? []).map(job => ({
      ...job,
      // Epoch milliseconds are correct for the column and unreadable in a
      // conversation, so both are returned.
      scheduled_for: job.scheduled_date ? new Date(job.scheduled_date).toISOString() : null,
      customer_name: job.customer_snapshot?.name ?? null,
      address: job.customer_snapshot?.address ?? null,
    })),
  });
}

async function createJob(
  caller: ApiCaller,
  body: Record<string, unknown>,
  json: (b: unknown, s?: number) => Response,
  fail: (p: Problem) => Response,
) {
  const title = text(body.title);
  if (!title) {
    return fail({
      status: 400,
      error: 'A job needs a title.',
      hint: 'Send { title, date, time, customer_name or customer_id, notes, price }.',
    });
  }

  // Accepts what the engineer said — "9pm tomorrow", "Tuesday 11am" — as
  // well as an exact date. Resolved server-side because the server knows what
  // day it is and that the engineer is in Europe/London; a model computing the
  // timestamp gets both wrong quietly.
  const when = resolveWhen(body.date ?? body.scheduled_date ?? body.when, body.time);
  if (when === null) {
    return fail({
      status: 400,
      error: 'A job needs a day.',
      hint: 'Send date as the engineer said it — "9pm tomorrow", "Tuesday 11am", "18 December" — or an exact "2026-12-18". A time on its own is not enough.',
    });
  }

  // A customer is optional on a job, unlike on an invoice — an engineer books
  // "check the boiler at number 14" before the customer record exists.
  let customer: Record<string, any> | null = null;
  if (text(body.customer_id) || text(body.customer_name)) {
    const resolved = await resolveCustomer(caller.db, caller.companyId, body);
    if (isProblem(resolved)) return fail(resolved);
    customer = resolved;
  }

  const draft = {
    title,
    scheduled_for: when.resolved,
    estimated_duration: num(body.duration_minutes ?? body.estimated_duration, 60),
    status: text(body.status) || 'pending',
    price: body.price === undefined || body.price === null ? null : num(body.price, 0),
    notes: text(body.notes) || null,
    customer: customer ? {customer_id: customer.id, name: customer.name} : null,
  };

  if (body.dry_run === true) return json({ok: true, dry_run: true, would_create: draft});

  const {reference, number} = await reserveJobNumber(caller.db, caller.companyId);

  const {data, error} = await caller.db.from('jobs').insert({
    company_id: caller.companyId,
    reference,
    title,
    customer_id: customer?.id ?? null,
    customer_snapshot: customer ? buildSnapshot(customer) : null,
    // An array, as the app writes it. An unassigned job appears for nobody, so
    // it goes to whoever the key belongs to.
    assigned_to: [caller.userId],
    status: draft.status,
    scheduled_date: when.timestamp,
    estimated_duration: draft.estimated_duration,
    price: draft.price,
    notes: draft.notes,
  }).select(JOB_COLUMNS).single();

  if (error) throw new Error(error.message);
  await advanceJobNumber(caller.db, caller.companyId, number);

  console.log('[api] job created', JSON.stringify({by: caller.userId, job: data.id, reference}));
  // The resolved day is stated back, because a relative phrase is a guess
  // about intent and a wrong guess must be visible rather than silent.
  return json({
    ok: true,
    job: {...data, scheduled_for: when.resolved},
    booked_for: when.resolved,
    note: when.assumedTime ? 'No time was given, so 9am was used.' : undefined,
  }, 201);
}

async function updateJob(
  caller: ApiCaller,
  id: string,
  body: Record<string, unknown>,
  json: (b: unknown, s?: number) => Response,
  fail: (p: Problem) => Response,
) {
  const {data: existing} = await caller.db.from('jobs').select(JOB_COLUMNS)
    .eq('company_id', caller.companyId).eq('id', id).maybeSingle();
  if (!existing) return fail({status: 404, error: 'No job with that id on this account.'});

  // Only what was sent is changed. A PATCH that rebuilt the whole row would
  // wipe the assignees and the customer snapshot, which is how the web editor
  // used to lose a team off a job.
  const patch: Record<string, unknown> = {};
  let movedTo: string | undefined;
  if (body.title !== undefined) patch.title = text(body.title);
  if (body.status !== undefined) patch.status = text(body.status);
  if (body.notes !== undefined) patch.notes = text(body.notes) || null;
  if (body.price !== undefined) patch.price = body.price === null ? null : num(body.price, 0);
  if (body.duration_minutes !== undefined) patch.estimated_duration = num(body.duration_minutes, 60);

  if (body.date !== undefined || body.scheduled_date !== undefined) {
    const when = resolveWhen(body.date ?? body.scheduled_date ?? body.when, body.time);
    if (when === null) {
      return fail({
        status: 400,
        error: 'That day could not be read.',
        hint: 'Send date as the engineer said it — "Friday morning", "tomorrow 2pm" — or an exact "2026-12-19".',
      });
    }
    patch.scheduled_date = when.timestamp;
    movedTo = when.resolved;
  }

  if (Object.keys(patch).length === 0) {
    return fail({
      status: 400,
      error: 'Nothing to change.',
      hint: 'Send any of title, status, date, time, duration_minutes, price, notes.',
    });
  }

  if (body.dry_run === true) {
    return json({ok: true, dry_run: true, job_id: id, would_change: patch});
  }

  const {data, error} = await caller.db.from('jobs').update(patch)
    .eq('id', id).eq('company_id', caller.companyId).select(JOB_COLUMNS).single();
  if (error) throw new Error(error.message);

  return json({ok: true, job: data, changed: Object.keys(patch), moved_to: movedTo});
}

async function listDocuments(caller: ApiCaller, url: URL, json: (b: unknown, s?: number) => Response) {
  const type = text(url.searchParams.get('type'));
  const status = text(url.searchParams.get('status'));

  let query = caller.db.from('documents').select(DOCUMENT_COLUMNS)
    .eq('company_id', caller.companyId)
    .order('created_at', {ascending: false})
    .limit(Math.min(num(url.searchParams.get('limit'), 50), 200));

  if (type) query = query.eq('type', type);
  if (status) query = query.eq('status', status);

  const {data, error} = await query;
  if (error) throw new Error(error.message);

  return json({
    documents: (data ?? []).map(doc => ({
      ...doc,
      customer_name: doc.customer_snapshot?.name ?? null,
      view_url: viewUrl(doc.id),
    })),
  });
}

async function createDocument(
  caller: ApiCaller,
  body: Record<string, unknown>,
  json: (b: unknown, s?: number) => Response,
  fail: (p: Problem) => Response,
) {
  const rawType = text(body.type).toLowerCase() || 'invoice';
  if (rawType !== 'invoice' && rawType !== 'quote') {
    return fail({status: 400, error: 'type must be "invoice" or "quote".'});
  }

  const items = normaliseItems(body.items);
  if (items.length === 0) {
    return fail({
      status: 400,
      error: 'At least one line item with a description is required.',
      hint: 'items: [{ description, quantity, unitPrice, vatPercent }]. The total is computed from these.',
    });
  }

  const customer = await resolveCustomer(caller.db, caller.companyId, body);
  if (isProblem(customer)) return fail(customer);

  const discountPercent = num(body.discount_percent, 0);
  const issueDate = text(body.issue_date) || formatHumanDate(new Date());
  const paymentInfo = typeof body.payment_info === 'string'
    ? body.payment_info
    : await defaultPaymentInfo(caller.db, caller.companyId);

  const {payload, totals} = buildDocumentPayload({
    companyId: caller.companyId,
    userId: caller.userId,
    type: rawType,
    reference: 'pending',
    customer,
    items,
    discountPercent,
    issueDate,
    dueDate: text(body.due_date) || null,
    status: text(body.status) || (rawType === 'quote' ? 'Sent' : 'Unpaid'),
    notes: text(body.notes) || null,
    paymentInfo,
  });

  if (body.dry_run === true) {
    return json({
      ok: true,
      dry_run: true,
      would_create: {
        type: rawType,
        customer: {customer_id: customer.id, name: payload.customer_snapshot.name},
        items,
        subtotal: totals.subtotal,
        vat: totals.vat,
        discount: totals.discountAmount,
        total: totals.grandTotal,
        issue_date: issueDate,
      },
    });
  }

  // Reserved only now, so a dry run or a refusal never burns a number.
  const rpc = rawType === 'quote' ? 'get_next_quote_reference' : 'get_next_invoice_reference';
  const {data: reference, error: refError} = await caller.db
    .rpc(rpc, {reserve: true, p_company_id: caller.companyId});
  if (refError || typeof reference !== 'string') {
    throw new Error(`Could not reserve a reference: ${refError?.message ?? 'unknown'}`);
  }

  payload.reference = reference;
  payload.number = parseInt(reference.replace(/\D/g, ''), 10) || 1;

  const {data: created, error} = await caller.db.from('documents').insert(payload)
    .select('id, reference, type, status, total').single();
  if (error) throw new Error(error.message);

  console.log('[api] document created', JSON.stringify({
    by: caller.userId, document: created.id, reference, total: totals.grandTotal,
  }));

  return json({
    ok: true,
    document: {
      ...created,
      subtotal: totals.subtotal,
      vat: totals.vat,
      customer: {customer_id: customer.id, name: payload.customer_snapshot.name},
      view_url: viewUrl(created.id),
    },
  }, 201);
}
