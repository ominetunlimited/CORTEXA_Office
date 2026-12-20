// Firebase Cloud Messaging (HTTP v1) sender for the Android app. No third-party library: the service account signs a
// short-lived token request with Web Crypto, and Google's endpoints do the rest. Pure, so it is unit tested here.
import { isPermanentFailure, type Fetch, type PushPayload } from './notify.ts';

export interface ServiceAccount { project_id: string; client_email: string; private_key: string }

export function parseServiceAccount(raw: string | undefined | null): ServiceAccount | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw);
    if (typeof j.project_id === 'string' && typeof j.client_email === 'string' && typeof j.private_key === 'string' && j.private_key.includes('PRIVATE KEY')) {
      return { project_id: j.project_id, client_email: j.client_email, private_key: j.private_key };
    }
  } catch { /* not JSON */ }
  return null;
}

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b as ArrayBuffer);
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const pemToDer = (pem: string) => {
  const body = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export async function signAssertion(sa: ServiceAccount, nowSeconds: number, subtle: SubtleCrypto = crypto.subtle): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: FCM_SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600 }));
  const key = await subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64url(sig)}`;
}

export interface AccessToken { token: string; expiresAt: number }
export async function fetchAccessToken(f: Fetch, sa: ServiceAccount, nowSeconds: number, subtle?: SubtleCrypto): Promise<AccessToken> {
  const assertion = await signAssertion(sa, nowSeconds, subtle);
  const r = await f(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!r.ok) throw new Error(`Google sign-in for push returned ${r.status}`);
  const j = await r.json();
  if (typeof j.access_token !== 'string') throw new Error('Google sign-in for push returned no token');
  return { token: j.access_token, expiresAt: nowSeconds + (Number(j.expires_in) || 3600) };
}

/** The message carries the same generic text as web push. It is a notification message, so the system shows it even
 *  when the app is closed, and the link rides along as data for the tap. */
export function buildFcmMessage(deviceToken: string, p: PushPayload) {
  return {
    message: {
      token: deviceToken,
      notification: { title: p.title, body: p.body },
      data: { url: p.url, tag: p.tag },
      android: {
        priority: 'HIGH', ttl: '3600s', collapse_key: p.tag,
        notification: { channel_id: 'cortexa', tag: p.tag, icon: 'ic_stat_cortexa', color: '#0B8CD0' },
      },
    },
  };
}

export interface FcmResult { ok: boolean; unregistered?: boolean; transient?: boolean; error?: string }
export async function sendFcm(f: Fetch, projectId: string, accessToken: string, deviceToken: string, p: PushPayload): Promise<FcmResult> {
  try {
    const r = await f(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(buildFcmMessage(deviceToken, p)),
    });
    if (r.ok) return { ok: true };
    let status = ''; try { status = (await r.json())?.error?.status ?? ''; } catch { /* body is a courtesy */ }
    if (r.status === 404 || status === 'UNREGISTERED') return { ok: false, unregistered: true, error: 'the phone is no longer registered' };
    if (r.status === 400 && status === 'INVALID_ARGUMENT') return { ok: false, unregistered: true, error: 'the phone token is invalid' };
    if (r.status === 401 || r.status === 403) return { ok: false, transient: true, error: `Firebase refused the sender (${r.status}); check the service account` };
    return { ok: false, transient: !isPermanentFailure(r.status), error: `Firebase returned ${r.status}` };
  } catch { return { ok: false, transient: true, error: 'Firebase unreachable' }; }
}
