// Creates an "App Review" demo account that:
//  • Apple App Review can sign in with (email + password)
//  • Shows the paywall on launch (subscription_tier='starter', expired)
//  • Has a small but realistic amount of seeded data so screens aren't empty
//
// Usage:
//   SUPABASE_SERVICE_ROLE_KEY=...  \
//   EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co \
//   node scripts/seed-app-review-account.mjs
//
// Optional overrides:
//   --email=demo@gaspilot.app
//   --password='AppleReview!2026'
//   --reset (recreate from scratch, deleting existing demo data)

import { createClient } from '@supabase/supabase-js';

const DEFAULTS = {
  email: 'applereview@gaspilot.app',
  password: 'AppleReview!2026',
  displayName: 'App Review Tester',
  companyName: 'GasPilot Review Demo',
  companyAddress: '42 Kingsway, London WC2B 6SE',
  companyPhone: '020 7946 0958',
  trade: 'Gas Engineer',
};

const DEMO_NOTE_PREFIX = 'DEMO-SEED:';

function parseArgs(argv) {
  return argv.reduce((acc, entry) => {
    if (!entry.startsWith('--')) return acc;
    const [rawKey, rawValue] = entry.slice(2).split('=');
    acc[rawKey] = rawValue ?? true;
    return acc;
  }, {});
}

function requireEnv() {
  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error('Set SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in the environment.');
  }
  return { url, serviceRoleKey };
}

async function findUserByEmail(supabase, email) {
  const target = email.toLowerCase();
  let page = 1;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const match = (data?.users || []).find((u) => u.email?.toLowerCase() === target);
    if (match) return match;
    if ((data?.users || []).length < 200) return null;
    page += 1;
  }
}

async function ensureAuthUser(supabase, email, password, displayName) {
  const existing = await findUserByEmail(supabase, email);
  if (existing) {
    // Ensure password and confirmed status are exactly what App Review expects.
    const { data, error } = await supabase.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
      user_metadata: { ...(existing.user_metadata || {}), display_name: displayName, role: 'admin' },
    });
    if (error) throw error;
    return data.user;
  }
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName, role: 'admin' },
  });
  if (error) throw error;
  return data.user;
}

async function ensureCompany(supabase, name) {
  const { data: existing } = await supabase
    .from('companies')
    .select('*')
    .eq('name', name)
    .maybeSingle();
  if (existing) return existing;

  const { data, error } = await supabase
    .from('companies')
    .insert({
      name,
      address: DEFAULTS.companyAddress,
      email: DEFAULTS.email,
      phone: DEFAULTS.companyPhone,
      trade: DEFAULTS.trade,
      settings: { nextJobNumber: 1, nextInvoiceNumber: 1, nextQuoteNumber: 1 },
    })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

async function upsertAdminProfile(supabase, user, company) {
  // Subscription is intentionally lapsed: tier='starter' with an
  // expires_at in the recent past. The SubscriptionContext fast path then
  // resolves isPro=false on cold start, so the paywall is visible to App
  // Review. They can then exercise "Restore Purchases" and the IAP buttons
  // against Apple's sandbox.
  const expiredAt = new Date();
  expiredAt.setDate(expiredAt.getDate() - 7);

  const payload = {
    id: user.id,
    email: user.email,
    display_name: DEFAULTS.displayName,
    company_id: company.id,
    role: 'admin',
    accepted_gas_safe_terms: true,
    gas_safe_terms_accepted_at: new Date().toISOString(),
    subscription_tier: 'starter',
    subscription_type: 'monthly',
    subscription_expires_at: expiredAt.toISOString(),
    admin_override: false,
  };

  const { error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' });
  if (error) throw error;
}

function addDays(date, n) {
  const next = new Date(date);
  next.setDate(next.getDate() + n);
  return next;
}

function buildAddress(c) {
  return [c.address_line_1, c.city, c.postal_code].filter(Boolean).join(', ');
}

function buildSnapshot(c) {
  return {
    name: c.name,
    company_name: c.company_name || null,
    address_line_1: c.address_line_1,
    city: c.city,
    postal_code: c.postal_code,
    phone: c.phone || null,
    email: c.email || null,
    site_contact_name: c.name,
    site_contact_email: c.email || null,
    address: buildAddress(c),
  };
}

async function seedMinimalData(supabase, companyId, adminId) {
  // Clean previous demo rows so re-runs are idempotent.
  const { data: oldJobs } = await supabase
    .from('jobs')
    .select('id')
    .eq('company_id', companyId)
    .ilike('notes', `${DEMO_NOTE_PREFIX}%`);
  const oldJobIds = (oldJobs || []).map((j) => j.id);
  if (oldJobIds.length) {
    await supabase.from('job_activity').delete().in('job_id', oldJobIds);
    await supabase.from('jobs').delete().in('id', oldJobIds);
  }
  await supabase
    .from('documents')
    .delete()
    .eq('company_id', companyId)
    .ilike('notes', `${DEMO_NOTE_PREFIX}%`);
  await supabase
    .from('customers')
    .delete()
    .eq('company_id', companyId)
    .ilike('email', '%@review.gaspilot.example%');

  const customers = [
    {
      name: 'Sarah Lewis',
      company_name: 'Lewis Lettings',
      address_line_1: '12 Marlborough Road',
      city: 'London',
      postal_code: 'NW8 0PG',
      phone: '07700 900111',
      email: 'sarah.lewis@review.gaspilot.example',
    },
    {
      name: 'Tom Wright',
      company_name: '',
      address_line_1: '5 Beech Lane',
      city: 'Manchester',
      postal_code: 'M14 6FS',
      phone: '07700 900222',
      email: 'tom.wright@review.gaspilot.example',
    },
    {
      name: 'Priya Shah',
      company_name: 'Shah Property Group',
      address_line_1: '88 Castle Street',
      city: 'Edinburgh',
      postal_code: 'EH2 3BW',
      phone: '07700 900333',
      email: 'priya.shah@review.gaspilot.example',
    },
  ];

  const insertedCustomers = [];
  for (const c of customers) {
    const { data, error } = await supabase
      .from('customers')
      .insert({
        company_id: companyId,
        name: c.name,
        company_name: c.company_name || null,
        address_line_1: c.address_line_1,
        city: c.city,
        postal_code: c.postal_code,
        address: buildAddress(c),
        phone: c.phone,
        email: c.email,
      })
      .select('*')
      .single();
    if (error) throw error;
    insertedCustomers.push(data);
  }

  const today = new Date();
  const jobTemplates = [
    { title: 'Annual boiler service', custIdx: 0, days: 1, hour: 9 },
    { title: 'Landlord gas safety check (CP12)', custIdx: 1, days: 2, hour: 11 },
    { title: 'Combi swap survey', custIdx: 2, days: 4, hour: 14 },
    { title: 'Cooker safety check', custIdx: 0, days: 6, hour: 10 },
  ];

  let jobCounter = 1;
  for (const [i, t] of jobTemplates.entries()) {
    const cust = insertedCustomers[t.custIdx];
    const scheduled = addDays(today, t.days);
    scheduled.setHours(t.hour, 0, 0, 0);
    const { error } = await supabase
      .from('jobs')
      .insert({
        company_id: companyId,
        reference: `JR-${String(jobCounter).padStart(4, '0')}`,
        title: t.title,
        customer_id: cust.id,
        customer_snapshot: buildSnapshot(cust),
        assigned_to: [adminId],
        status: 'pending',
        scheduled_date: scheduled.getTime(),
        estimated_duration: '1 hour',
        price: 120 + i * 15,
        notes: `${DEMO_NOTE_PREFIX} ${t.title}`,
      });
    if (error) throw error;
    jobCounter += 1;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const email = String(args.email || DEFAULTS.email).toLowerCase();
  const password = String(args.password || DEFAULTS.password);
  const reset = !!args.reset;

  const { url, serviceRoleKey } = requireEnv();
  const supabase = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  console.log(`Preparing App Review demo account: ${email}`);

  const user = await ensureAuthUser(supabase, email, password, DEFAULTS.displayName);
  console.log(`  auth user id: ${user.id}`);

  const company = await ensureCompany(supabase, DEFAULTS.companyName);
  console.log(`  company:     ${company.name} (${company.id})`);

  await upsertAdminProfile(supabase, user, company);
  console.log('  profile:     subscription_tier=starter, expired 7 days ago');

  if (reset || !args['skip-data']) {
    await seedMinimalData(supabase, company.id, user.id);
    console.log('  data:        3 customers + 4 upcoming jobs');
  }

  console.log('');
  console.log('Done. Apple App Review credentials:');
  console.log(`  Email:    ${email}`);
  console.log(`  Password: ${password}`);
  console.log('');
  console.log('On cold start, this account will show the paywall (Starter, expired). The Restore Purchases');
  console.log('button and IAP buttons in Settings → Subscription are available for the reviewer to exercise.');
}

main().catch((err) => {
  console.error('Seed failed:', err.message || err);
  process.exitCode = 1;
});
