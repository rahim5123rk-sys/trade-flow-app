// Authenticating an assistant against the GasPilot API.
//
// Two credentials are accepted on purpose:
//
//  * An API key (gp_live_…), which is what an assistant uses. Created once in
//    the app, never expires, revocable.
//  * A Supabase user access token, which is what the app and the portal
//    already send. Accepting it means the same endpoints serve the website
//    without a second implementation.
//
// Both resolve to the same thing — a company, a user and a set of scopes — so
// every handler below the auth layer is written once.

import {createClient, SupabaseClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {hashApiKey, hasProAccess} from './api-credentials.ts';

// Re-exported: callers import them from here, and they live in a module with
// no client at scope so they can be tested.
export {hashApiKey, hasProAccess};

export const API_KEY_PREFIX = 'gp_live_';

export interface ApiCaller {
  companyId: string;
  userId: string;
  scopes: string[];
  /** How they authenticated, for logging and for error wording. */
  via: 'api_key' | 'user_token';
  /** Service-role client. Handlers scope every query by companyId themselves. */
  db: SupabaseClient;
}

export interface AuthFailure {
  status: number;
  error: string;
  hint?: string;
}

function serviceClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {auth: {persistSession: false}},
  );
}

/**
 * Resolve the caller, or explain why not.
 *
 * Every failure says what to send instead. An assistant cannot infer intent
 * from a bare 401, and the person reading its output is an engineer, not
 * whoever wrote the integration.
 */
export async function authenticate(req: Request): Promise<ApiCaller | AuthFailure> {
  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) {
    return {
      status: 401,
      error: 'Missing credentials.',
      hint: `Send Authorization: Bearer <key>, using an API key from the GasPilot app (Settings → Connect an assistant). Keys start with ${API_KEY_PREFIX}`,
    };
  }

  const db = serviceClient();

  // ── An API key ──
  if (token.startsWith(API_KEY_PREFIX)) {
    const {data, error} = await db.rpc('verify_api_key', {p_key_hash: await hashApiKey(token)});
    const row = Array.isArray(data) ? data[0] : data;

    if (error || !row?.company_id) {
      return {
        status: 401,
        error: 'That API key is not valid, or it has been revoked.',
        hint: 'Create a new one in the GasPilot app under Settings → Connect an assistant.',
      };
    }

    const gate = await proGate(db, row.user_id);
    if (gate) return gate;

    return {
      companyId: row.company_id,
      userId: row.user_id,
      scopes: Array.isArray(row.scopes) ? row.scopes : ['read'],
      via: 'api_key',
      db,
    };
  }

  // ── A Supabase user access token, as the app and portal send ──
  const {data: auth, error: authError} = await db.auth.getUser(token);
  if (authError || !auth?.user) {
    return {
      status: 401,
      error: 'That token is not valid or has expired.',
      hint: `For an assistant, use a GasPilot API key instead — it does not expire. Keys start with ${API_KEY_PREFIX}`,
    };
  }

  const {data: profile} = await db
    .from('profiles')
    .select('company_id, subscription_tier, subscription_expires_at, trial_ends_at')
    .eq('id', auth.user.id)
    .maybeSingle();

  if (!profile?.company_id) {
    return {status: 403, error: 'That account has no company, so it cannot use the API.'};
  }
  if (!hasProAccess(profile)) return proRefusal();

  return {
    companyId: profile.company_id,
    userId: auth.user.id,
    scopes: ['read', 'write'],
    via: 'user_token',
    db,
  };
}

async function proGate(db: SupabaseClient, userId: string): Promise<AuthFailure | null> {
  const {data: profile} = await db
    .from('profiles')
    .select('subscription_tier, subscription_expires_at, trial_ends_at')
    .eq('id', userId)
    .maybeSingle();

  return hasProAccess(profile) ? null : proRefusal();
}

function proRefusal(): AuthFailure {
  return {
    status: 403,
    error: 'The GasPilot API is a Pro feature.',
    hint: 'Upgrade in the app under Settings → Subscription. Existing data is unaffected.',
  };
}

export function isAuthFailure(value: ApiCaller | AuthFailure): value is AuthFailure {
  return (value as AuthFailure).status !== undefined;
}

/** Refuse a write on a read-only key, saying which key needs changing. */
export function requireWrite(caller: ApiCaller): AuthFailure | null {
  if (caller.scopes.includes('write')) return null;
  return {
    status: 403,
    error: 'This API key is read-only.',
    hint: 'Create a key with write access in the app under Settings → Connect an assistant.',
  };
}
