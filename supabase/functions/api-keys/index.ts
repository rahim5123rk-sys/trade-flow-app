// Creating, listing and revoking API keys.
//
// Separate from the API itself because this is the one thing an API key must
// never be able to do: a leaked key cannot mint more keys or revoke the ones
// that would be used to stop it. Authentication here is a Supabase user token
// only — it is called from the app, by a signed-in person.
//
// The raw key is returned exactly once, by the call that creates it. There is
// no endpoint that can read one back, because the server does not have it:
// only a SHA-256 hash is stored.

import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {appCorsHeadersFor} from '../_shared/app-cors.ts';
import {API_KEY_PREFIX, hashApiKey, hasProAccess} from '../_shared/api-auth.ts';

/**
 * 32 bytes of CSPRNG output, base64url, prefixed.
 *
 * Base64url rather than hex so the key is shorter to copy, and no padding so
 * it survives being pasted into a URL or a shell by someone who should not
 * have to think about it.
 */
function generateKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const b64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${API_KEY_PREFIX}${b64}`;
}

Deno.serve(async (req) => {
  const cors = appCorsHeadersFor(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body, null, 2), {
    status, headers: {...cors, 'Content-Type': 'application/json'},
  });

  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});

  const header = req.headers.get('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

  if (!token) return json({error: 'Sign in to manage API keys.'}, 401);
  if (token.startsWith(API_KEY_PREFIX)) {
    return json({
      error: 'An API key cannot manage API keys.',
      hint: 'Create and revoke keys in the GasPilot app, signed in as yourself.',
    }, 403);
  }

  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    {auth: {persistSession: false}},
  );

  const {data: auth, error: authError} = await db.auth.getUser(token);
  if (authError || !auth?.user) return json({error: 'That session has expired. Sign in again.'}, 401);

  const userId = auth.user.id;
  const {data: profile} = await db
    .from('profiles')
    .select('company_id, subscription_tier, subscription_expires_at, trial_ends_at')
    .eq('id', userId)
    .maybeSingle();

  if (!profile?.company_id) {
    return json({error: 'That account has no company, so it cannot create API keys.'}, 403);
  }
  if (!hasProAccess(profile)) {
    return json({
      error: 'Connecting an assistant is a GasPilot Pro feature.',
      hint: 'Upgrade under Settings → Subscription.',
    }, 403);
  }

  try {
    // ── List ──
    if (req.method === 'GET') {
      const {data, error} = await db.from('api_keys')
        .select('id, name, key_prefix, scopes, last_used_at, revoked_at, created_at')
        .eq('user_id', userId)
        .order('created_at', {ascending: false});
      if (error) throw new Error(error.message);
      return json({keys: data ?? []});
    }

    const body = await req.json().catch(() => ({}));

    // ── Revoke ──
    if (req.method === 'DELETE' || body.action === 'revoke') {
      const id = String(body.id ?? '').trim();
      if (!id) return json({error: 'Send the id of the key to revoke.'}, 400);

      const {data, error} = await db.from('api_keys')
        .update({revoked_at: new Date().toISOString()})
        .eq('id', id).eq('user_id', userId).is('revoked_at', null)
        .select('id, name').maybeSingle();

      if (error) throw new Error(error.message);
      if (!data) return json({error: 'No active key with that id.'}, 404);

      console.log('[api-keys] revoked', JSON.stringify({by: userId, key: id}));
      return json({ok: true, revoked: data});
    }

    // ── Create ──
    if (req.method === 'POST') {
      const name = String(body.name ?? '').trim() || 'AI assistant';
      const readOnly = body.read_only === true;
      const scopes = readOnly ? ['read'] : ['read', 'write'];

      // A cap, because every key is a standing credential and an engineer who
      // has made nine has lost track of them.
      const {count} = await db.from('api_keys')
        .select('id', {count: 'exact', head: true})
        .eq('user_id', userId).is('revoked_at', null);

      if ((count ?? 0) >= 10) {
        return json({
          error: 'You already have 10 active keys.',
          hint: 'Revoke one you no longer use before creating another.',
        }, 409);
      }

      const key = generateKey();
      const {data, error} = await db.from('api_keys').insert({
        company_id: profile.company_id,
        user_id: userId,
        name,
        key_prefix: key.slice(0, 12),
        key_hash: await hashApiKey(key),
        scopes,
      }).select('id, name, key_prefix, scopes, created_at').single();

      if (error) throw new Error(error.message);

      console.log('[api-keys] created', JSON.stringify({by: userId, key: data.id, scopes}));

      return json({
        ok: true,
        // The only time this is ever returned. Nothing can read it back.
        key,
        shown_once: true,
        record: data,
      }, 201);
    }

    return json({error: `Use GET, POST or DELETE, not ${req.method}.`}, 405);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Something went wrong';
    console.error('[api-keys]', message);
    return json({error: message}, 500);
  }
});
