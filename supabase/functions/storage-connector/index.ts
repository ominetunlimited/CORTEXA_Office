// Edge Function: storage-connector (Stage 7B)
// Connects CORTEXA to the cloud storage an organisation or person chooses, and copies documents to and from it.
// The browser never sees a stored secret. Secrets are encrypted with AES-GCM (key from STORAGE_ENCRYPTION_KEY,
// connection id as additional data) and live in a table no client role can read.
//
// Secrets (Supabase > Edge Functions > Secrets, never in the repository):
//   STORAGE_ENCRYPTION_KEY            32 random bytes, base64 (without it every action answers "not configured")
//   SITE_URL                          the public address of the app
//   OAUTH_<PROVIDER>_CLIENT_ID / _CLIENT_SECRET   for each OAuth provider you switch on, for example
//   OAUTH_GOOGLE_DRIVE_CLIENT_ID, OAUTH_ONEDRIVE_CLIENT_ID, OAUTH_DROPBOX_CLIENT_ID, OAUTH_BOX_CLIENT_ID
// Provided automatically: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//
// verify_jwt is off because the OAuth return (a browser redirect) carries no JWT. Every other action checks the
// caller's JWT itself, and every database read goes through the caller's own rights (row level security).
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  ConnectorError, MAX_BYTES, decryptSecret, encryptSecret, fromBase64, oauthAuthUrl, oauthExchange,
  providerDef, runConnector, safeName, signState, toBase64, verifyState, type Conn, type OAuthApp,
} from '../_shared/connectors.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const env = (k: string) => Deno.env.get(k) ?? '';
const SELF = () => `${env('SUPABASE_URL')}/functions/v1/storage-connector`;
const oauthApp = (provider: string): OAuthApp | undefined => {
  const p = `OAUTH_${provider.toUpperCase()}`;
  const clientId = env(`${p}_CLIENT_ID`), clientSecret = env(`${p}_CLIENT_SECRET`);
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
};

function fail(e: unknown) {
  if (e instanceof ConnectorError) {
    const status = e.code === 'config' ? 400 : e.code === 'auth' ? 401 : e.code === 'not_found' ? 404 : e.code === 'too_large' ? 413 : 502;
    return json({ error: e.message, code: e.code }, status);
  }
  return json({ error: 'The cloud storage request failed.' }, 500);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const key = env('STORAGE_ENCRYPTION_KEY');
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // ---- OAuth return (browser redirect from the provider) -------------------------------------------------
  const url = new URL(req.url);
  if (req.method === 'GET' && (url.searchParams.has('code') || url.searchParams.has('error'))) {
    const site = env('SITE_URL') || '/';
    const back = (r: string) => Response.redirect(`${site.replace(/\/$/, '')}/?cloud=${r}`, 302);
    if (!key || url.searchParams.has('error')) return back('cancelled');
    try {
      const st = await verifyState(key, url.searchParams.get('state') ?? '');
      const { data: c } = await service.from('storage_connections').select('id, provider_key, config, created_by').eq('id', st.cid).single();
      if (!c || c.created_by !== st.uid) return back('failed');
      const app = oauthApp(c.provider_key);
      if (!app) return back('notconfigured');
      const secret = await oauthExchange(fetch, c.provider_key, app, url.searchParams.get('code')!, SELF());
      const conn: Conn = { provider: c.provider_key, config: c.config ?? {}, secret };
      let status = 'Connected', err: string | null = null;
      try { await runConnector(fetch, conn, app, (a) => a.test()); } catch (e) { status = 'Needs attention'; err = (e as Error).message; }
      await service.from('storage_connection_secrets').upsert({ connection_id: c.id, ciphertext: await encryptSecret(key, c.id, secret), updated_at: new Date().toISOString() });
      await service.from('storage_connections').update({ status, last_error: err, last_checked_at: new Date().toISOString() }).eq('id', c.id);
      return back(status === 'Connected' ? 'connected' : 'failed');
    } catch (e) { return back(e instanceof ConnectorError && /expired/.test(e.message) ? 'expired' : 'failed'); }
  }

  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!key) return json({ error: 'Cloud storage is not switched on for this CORTEXA installation yet. An administrator of the platform must set the storage encryption key.', code: 'not_configured' }, 503);

  // ---- Authenticated actions -----------------------------------------------------------------------------
  const auth = req.headers.get('Authorization') ?? '';
  const user = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: who } = await user.auth.getUser();
  if (!who?.user) return json({ error: 'Please sign in again.' }, 401);
  const uid = who.user.id;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const action = String(body.action ?? '');
  const cid = String(body.connection_id ?? '');
  if (!/^[0-9a-f-]{36}$/.test(cid)) return json({ error: 'Unknown connection.' }, 400);

  // The caller's own rights decide whether the connection is visible at all.
  const { data: c } = await user.from('storage_connections').select('id, org_id, scope, provider_key, config, created_by').eq('id', cid).maybeSingle();
  if (!c) return json({ error: 'Connection not found.' }, 404);
  const def = providerDef(c.provider_key)!;
  const setStatus = (status: string, err?: string) => user.rpc('set_storage_connection_status', { p_id: cid, p_status: status, p_error: err ?? null });

  const loadConn = async (): Promise<{ conn: Conn; app?: OAuthApp }> => {
    const { data: s } = await service.from('storage_connection_secrets').select('ciphertext').eq('connection_id', cid).maybeSingle();
    if (!s) throw new ConnectorError('auth', 'This connection has no credentials yet. Connect it first.');
    return { conn: { provider: c.provider_key, config: c.config ?? {}, secret: await decryptSecret(key, cid, s.ciphertext) }, app: oauthApp(c.provider_key) };
  };
  const persist = async (refreshed?: { secret: Record<string, string> }) => {
    if (refreshed) await service.from('storage_connection_secrets').upsert({ connection_id: cid, ciphertext: await encryptSecret(key, cid, refreshed.secret), updated_at: new Date().toISOString() });
  };

  try {
    if (action === 'connect') {
      // s3 and webdav: the person types the keys once; they are encrypted and never returned.
      if (def.adapter === 'oauth') return json({ error: 'This provider connects through sign-in.' }, 400);
      if (c.created_by !== uid) return json({ error: 'Only the person who created this connection can set its credentials.' }, 403);
      const secret: Record<string, string> = {};
      for (const f of def.secrets) {
        const v = String(body.secret?.[f.key] ?? '').trim();
        if (!v || v.length > 500) return json({ error: `${f.label} is required.` }, 400);
        secret[f.key] = v;
      }
      const conn: Conn = { provider: c.provider_key, config: c.config ?? {}, secret };
      try { await runConnector(fetch, conn, undefined, (a) => a.test()); }
      catch (e) { await setStatus('Needs attention', (e as Error).message); throw e; }
      await service.from('storage_connection_secrets').upsert({ connection_id: cid, ciphertext: await encryptSecret(key, cid, secret), updated_at: new Date().toISOString() });
      await setStatus('Connected');
      return json({ ok: true });
    }
    if (action === 'oauth_begin') {
      if (def.adapter !== 'oauth') return json({ error: 'This provider does not use sign-in.' }, 400);
      if (c.created_by !== uid) return json({ error: 'Only the person who created this connection can sign it in.' }, 403);
      const app = oauthApp(c.provider_key);
      if (!app) return json({ error: `${def.name} sign-in has not been set up on this CORTEXA installation yet.`, code: 'not_configured' }, 503);
      const state = await signState(key, { cid, uid });
      return json({ url: oauthAuthUrl(c.provider_key, app, SELF(), state) });
    }
    if (action === 'disconnect') {
      await service.from('storage_connection_secrets').delete().eq('connection_id', cid);
      await setStatus('Pending');
      return json({ ok: true });
    }
    if (action === 'test') {
      const { conn, app } = await loadConn();
      try { const r = await runConnector(fetch, conn, app, (a) => a.test()); await persist(r.refreshed); await setStatus('Connected'); return json({ ok: true }); }
      catch (e) { await setStatus('Needs attention', (e as Error).message); throw e; }
    }
    if (action === 'list') {
      const { conn, app } = await loadConn();
      const r = await runConnector(fetch, conn, app, (a) => a.list());
      await persist(r.refreshed);
      return json({ files: r.result });
    }
    if (action === 'put') {
      // Permission gate first: the same rules as downloading the document inside CORTEXA, audited.
      const docId = String(body.document_id ?? '');
      const name = safeName(String(body.name ?? 'document'));
      const { error: perm } = await user.rpc('record_storage_transfer', { p_connection: cid, p_document: docId, p_direction: 'export', p_remote_name: name });
      if (perm) return json({ error: 'You are not allowed to copy this document to cloud storage.' }, 403);
      const bytes = fromBase64(String(body.data ?? ''));
      if (bytes.length > MAX_BYTES) return json({ error: 'This file is larger than the 15 MB limit for cloud copies.', code: 'too_large' }, 413);
      const { conn, app } = await loadConn();
      const r = await runConnector(fetch, conn, app, (a) => a.put(name, bytes, String(body.mime ?? 'application/octet-stream'), { openAsGoogleDoc: body.open_as_google_doc === true }));
      await persist(r.refreshed);
      return json({ ok: true, file: r.result });
    }
    if (action === 'get') {
      const docId = String(body.document_id ?? '');
      const { error: perm } = await user.rpc('record_storage_transfer', { p_connection: cid, p_document: docId, p_direction: 'import', p_remote_name: String(body.name ?? '') });
      if (perm) return json({ error: 'You are not allowed to add a version to this document.' }, 403);
      const { conn, app } = await loadConn();
      const r = await runConnector(fetch, conn, app, (a) => a.get(String(body.file_id ?? '')));
      await persist(r.refreshed);
      return json({ ok: true, name: r.result.name, mime: r.result.mime, data: toBase64(r.result.bytes) });
    }
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) { return fail(e); }
});
