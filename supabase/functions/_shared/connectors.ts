/* CORTEXA cloud storage connectors (Stage 7B).
   Pure TypeScript with only fetch and WebCrypto, so the same code runs in a Supabase Edge Function (Deno)
   and in the Node test suite. Nothing here reads configuration from the environment: the caller passes the
   connection, its decrypted secret and the OAuth application credentials.

   Three adapter families cover twelve providers:
     s3      AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO (AWS Signature V4, path-style)
     webdav  Nextcloud, ownCloud
     oauth   Google Drive, Microsoft OneDrive and SharePoint, Dropbox, Box

   HONESTY NOTE: requests follow each provider's published API. They are tested against a recorded mock, not
   against the live providers, because that needs the organisation's own accounts and credentials. */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type AdapterKind = 's3' | 'webdav' | 'oauth';

export interface ProviderDef {
  key: string; name: string; adapter: AdapterKind;
  /** non-secret settings the person must give */
  config: { key: string; label: string; placeholder?: string; optional?: boolean }[];
  /** secret values, stored encrypted and never returned to the browser (not used for oauth) */
  secrets: { key: string; label: string }[];
  note: string;
}

const S3_CONFIG = (endpointHint: string, needsEndpoint: boolean) => [
  { key: 'endpoint', label: 'Endpoint URL', placeholder: endpointHint, optional: !needsEndpoint },
  { key: 'region', label: 'Region', placeholder: 'us-east-1' },
  { key: 'bucket', label: 'Bucket name' },
  { key: 'prefix', label: 'Folder inside the bucket', placeholder: 'CORTEXA/', optional: true },
];
const S3_SECRETS = [{ key: 'accessKeyId', label: 'Access key ID' }, { key: 'secretAccessKey', label: 'Secret access key' }];
const DAV_CONFIG = [{ key: 'baseUrl', label: 'WebDAV address', placeholder: 'https://cloud.example.org/remote.php/dav/files/USERNAME/' }, { key: 'folder', label: 'Folder', placeholder: 'CORTEXA', optional: true }];
const DAV_SECRETS = [{ key: 'username', label: 'Username' }, { key: 'password', label: 'App password' }];
const OAUTH_CONFIG = [{ key: 'folder', label: 'Folder', placeholder: 'CORTEXA', optional: true }];

export const PROVIDERS: ProviderDef[] = [
  { key: 'google_drive', name: 'Google Drive', adapter: 'oauth', config: OAUTH_CONFIG, secrets: [], note: 'Sign in with Google. CORTEXA only sees files it creates (drive.file scope). Word files can be opened as Google Docs and brought back.' },
  { key: 'onedrive', name: 'Microsoft OneDrive and SharePoint', adapter: 'oauth', config: OAUTH_CONFIG, secrets: [], note: 'Sign in with a Microsoft work or personal account (Microsoft Graph, Files.ReadWrite).' },
  { key: 'dropbox', name: 'Dropbox', adapter: 'oauth', config: OAUTH_CONFIG, secrets: [], note: 'Sign in with Dropbox. Files go into an app folder path you choose.' },
  { key: 'box', name: 'Box', adapter: 'oauth', config: OAUTH_CONFIG, secrets: [], note: 'Sign in with Box. Files go into the folder named here, created if missing.' },
  { key: 'aws_s3', name: 'Amazon S3', adapter: 's3', config: S3_CONFIG('https://s3.eu-west-1.amazonaws.com (optional)', false), secrets: S3_SECRETS, note: 'Use an IAM user limited to one bucket (s3:PutObject, GetObject, ListBucket).' },
  { key: 'cloudflare_r2', name: 'Cloudflare R2', adapter: 's3', config: S3_CONFIG('https://ACCOUNT_ID.r2.cloudflarestorage.com', true), secrets: S3_SECRETS, note: 'Create an R2 API token with object read and write. Region is "auto".' },
  { key: 'backblaze_b2', name: 'Backblaze B2', adapter: 's3', config: S3_CONFIG('https://s3.us-west-004.backblazeb2.com', true), secrets: S3_SECRETS, note: 'Use a B2 application key with the S3-compatible endpoint shown for your bucket.' },
  { key: 'wasabi', name: 'Wasabi', adapter: 's3', config: S3_CONFIG('https://s3.eu-central-1.wasabisys.com (optional)', false), secrets: S3_SECRETS, note: 'Use a Wasabi access key pair limited to the bucket.' },
  { key: 'digitalocean_spaces', name: 'DigitalOcean Spaces', adapter: 's3', config: S3_CONFIG('https://fra1.digitaloceanspaces.com (optional)', false), secrets: S3_SECRETS, note: 'Create a Spaces access key. The region is the data centre, for example fra1.' },
  { key: 'minio', name: 'MinIO (self-hosted S3)', adapter: 's3', config: S3_CONFIG('https://minio.example.org', true), secrets: S3_SECRETS, note: 'For organisations that host their own S3-compatible storage.' },
  { key: 'nextcloud', name: 'Nextcloud', adapter: 'webdav', config: DAV_CONFIG, secrets: DAV_SECRETS, note: 'Create an app password in Nextcloud (Settings, Security) rather than using your main password.' },
  { key: 'owncloud', name: 'ownCloud', adapter: 'webdav', config: DAV_CONFIG, secrets: DAV_SECRETS, note: 'Create an app password in ownCloud (Settings, Security).' },
];
export const providerDef = (k: string) => PROVIDERS.find((p) => p.key === k);

export interface Conn { provider: string; config: Record<string, string>; secret: Record<string, string> }
export interface OAuthApp { clientId: string; clientSecret: string }
export interface RemoteFile { id: string; name: string; size?: number; modified?: string; folder: boolean; mime?: string }
export interface PutResult { id: string; url?: string; name: string }
export interface GetResult { bytes: Uint8Array; name: string; mime: string }
/** Returned when an OAuth access token was refreshed so the caller can store the new secret. */
export interface Refreshed { secret: Record<string, string> }

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer : b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (d: string | Uint8Array) => crypto.subtle.digest('SHA-256', typeof d === 'string' ? enc.encode(d) : d as BufferSource);
const hmac = async (key: ArrayBuffer | Uint8Array | string, data: string) => {
  const raw = typeof key === 'string' ? enc.encode(key) : key;
  const k = await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
};
export class ConnectorError extends Error {
  code: 'config' | 'auth' | 'not_found' | 'remote' | 'too_large';
  constructor(code: 'config' | 'auth' | 'not_found' | 'remote' | 'too_large', m: string) { super(m); this.code = code; }
}

async function expectOk(r: Response, what: string): Promise<Response> {
  if (r.ok) return r;
  if (r.status === 401 || r.status === 403) throw new ConnectorError('auth', `${what}: the provider refused the credentials (HTTP ${r.status}). Reconnect or check the permissions.`);
  if (r.status === 404) throw new ConnectorError('not_found', `${what}: not found (HTTP 404). Check the bucket, folder or address.`);
  throw new ConnectorError('remote', `${what}: the provider returned HTTP ${r.status}.`);
}
const uriEnc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const cleanSeg = (s: string) => s.split('/').filter((x) => x && x !== '.' && x !== '..').join('/');
export const safeName = (n: string) => n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'document';

/* ------------------------------ AWS Signature V4 ------------------------------ */
export async function signV4(o: { method: string; url: string; region: string; service: string; accessKeyId: string; secretAccessKey: string; payload: Uint8Array | string; amzDate?: string; headers?: Record<string, string> }) {
  const u = new URL(o.url);
  const amzDate = o.amzDate ?? new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const payloadHash = hex(await sha256(o.payload));
  const hdrs: Record<string, string> = { host: u.host, 'x-amz-date': amzDate, ...(o.service === 's3' ? { 'x-amz-content-sha256': payloadHash } : {}), ...(o.headers ?? {}) };
  const names = Object.keys(hdrs).map((h) => h.toLowerCase()).sort();
  const lower: Record<string, string> = Object.fromEntries(Object.entries(hdrs).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join('');
  const query = [...u.searchParams.entries()].map(([k, v]) => [uriEnc(k), uriEnc(v)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonicalPath = o.service === 's3' ? u.pathname.split('/').map((s) => uriEnc(decodeURIComponent(s))).join('/') : u.pathname;
  const canonical = [o.method, canonicalPath || '/', query, canonicalHeaders, names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${o.region}/${o.service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, hex(await sha256(canonical))].join('\n');
  const kDate = await hmac('AWS4' + o.secretAccessKey, day);
  const kRegion = await hmac(kDate, o.region); const kService = await hmac(kRegion, o.service); const kSigning = await hmac(kService, 'aws4_request');
  const signature = hex(await hmac(kSigning, toSign));
  return { headers: { ...hdrs, authorization: `AWS4-HMAC-SHA256 Credential=${o.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` }, signature, payloadHash };
}

/* ------------------------------ S3-compatible ------------------------------ */
const S3_DEFAULT_ENDPOINT: Record<string, (c: Record<string, string>) => string> = {
  aws_s3: (c) => `https://s3.${c.region}.amazonaws.com`,
  wasabi: (c) => `https://s3.${c.region}.wasabisys.com`,
  digitalocean_spaces: (c) => `https://${c.region}.digitaloceanspaces.com`,
};
function s3Base(c: Conn) {
  const endpoint = (c.config.endpoint || S3_DEFAULT_ENDPOINT[c.provider]?.(c.config) || '').replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/.test(endpoint)) throw new ConnectorError('config', 'The endpoint must be a full https:// address.');
  if (!c.config.bucket || !c.config.region) throw new ConnectorError('config', 'The bucket and region are required.');
  if (!c.secret.accessKeyId || !c.secret.secretAccessKey) throw new ConnectorError('config', 'The access key is missing.');
  const prefix = cleanSeg(c.config.prefix ?? '');
  return { endpoint, bucket: c.config.bucket, region: c.config.region, prefix: prefix ? prefix + '/' : '' };
}
async function s3Call(f: Fetch, c: Conn, method: string, key: string, query: Record<string, string> = {}, body?: Uint8Array, headers: Record<string, string> = {}, now?: string) {
  const b = s3Base(c);
  const u = new URL(`${b.endpoint}/${uriEnc(b.bucket)}${key ? '/' + key.split('/').map(uriEnc).join('/') : ''}`);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const s = await signV4({ method, url: u.toString(), region: b.region, service: 's3', accessKeyId: c.secret.accessKeyId, secretAccessKey: c.secret.secretAccessKey, payload: body ?? '', headers, amzDate: now });
  return f(u.toString(), { method, headers: s.headers, body: body as BodyInit | undefined });
}
const xmlAll = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const xmlOne = (xml: string, tag: string) => xmlAll(xml, tag)[0];
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const s3 = {
  async test(f: Fetch, c: Conn) { const b = s3Base(c); await expectOk(await s3Call(f, c, 'GET', '', { 'list-type': '2', 'max-keys': '1', ...(b.prefix ? { prefix: b.prefix } : {}) }), 'Bucket check'); },
  async put(f: Fetch, c: Conn, name: string, bytes: Uint8Array, mime: string): Promise<PutResult> {
    const b = s3Base(c); const key = b.prefix + safeName(name);
    await expectOk(await s3Call(f, c, 'PUT', key, {}, bytes, { 'content-type': mime || 'application/octet-stream' }), 'Upload');
    return { id: key, name: safeName(name) };
  },
  async list(f: Fetch, c: Conn): Promise<RemoteFile[]> {
    const b = s3Base(c);
    const r = await expectOk(await s3Call(f, c, 'GET', '', { 'list-type': '2', 'max-keys': '200', delimiter: '/', ...(b.prefix ? { prefix: b.prefix } : {}) }), 'Listing');
    const xml = await r.text();
    return xmlAll(xml, 'Contents').map((x) => ({ id: unxml(xmlOne(x, 'Key') ?? ''), name: unxml(xmlOne(x, 'Key') ?? '').slice(b.prefix.length), size: Number(xmlOne(x, 'Size') ?? 0), modified: xmlOne(x, 'LastModified'), folder: false }))
      .filter((x) => x.name && !x.name.endsWith('/'));
  },
  async get(f: Fetch, c: Conn, id: string): Promise<GetResult> {
    const b = s3Base(c); if (b.prefix && !id.startsWith(b.prefix)) throw new ConnectorError('config', 'That file is outside the connected folder.');
    const r = await expectOk(await s3Call(f, c, 'GET', id), 'Download');
    return { bytes: new Uint8Array(await r.arrayBuffer()), name: id.split('/').pop() ?? 'file', mime: r.headers.get('content-type') ?? 'application/octet-stream' };
  },
};

/* ------------------------------ WebDAV (Nextcloud, ownCloud) ------------------------------ */
function davBase(c: Conn) {
  const base = (c.config.baseUrl ?? '').replace(/\/+$/, '');
  if (!/^https:\/\/[^\s/]+/.test(base)) throw new ConnectorError('config', 'The WebDAV address must start with https://.');
  if (!c.secret.username || !c.secret.password) throw new ConnectorError('config', 'The username and app password are required.');
  const folder = cleanSeg(c.config.folder ?? '');
  return { base, folder, auth: 'Basic ' + btoa(unescape(encodeURIComponent(`${c.secret.username}:${c.secret.password}`))) };
}
const davUrl = (b: { base: string }, path: string) => `${b.base}/${cleanSeg(path).split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
const dav = {
  async ensureFolder(f: Fetch, c: Conn) {
    const b = davBase(c); if (!b.folder) return;
    let acc = '';
    for (const seg of b.folder.split('/')) {
      acc = acc ? `${acc}/${seg}` : seg;
      const r = await f(davUrl(b, acc), { method: 'MKCOL', headers: { authorization: b.auth } });
      if (!(r.ok || r.status === 405 || r.status === 301)) await expectOk(r, 'Creating the folder'); // 405 means it already exists
    }
  },
  async test(f: Fetch, c: Conn) { const b = davBase(c); await expectOk(await f(davUrl(b, b.folder), { method: 'PROPFIND', headers: { authorization: b.auth, depth: '0' } }).then((r) => (r.status === 404 && b.folder ? new Response('', { status: 200 }) : r)), 'Connection check'); },
  async put(f: Fetch, c: Conn, name: string, bytes: Uint8Array, mime: string): Promise<PutResult> {
    const b = davBase(c); await dav.ensureFolder(f, c);
    const n = safeName(name);
    await expectOk(await f(davUrl(b, `${b.folder}/${n}`), { method: 'PUT', headers: { authorization: b.auth, 'content-type': mime || 'application/octet-stream' }, body: bytes as BodyInit }), 'Upload');
    return { id: `${b.folder ? b.folder + '/' : ''}${n}`, name: n };
  },
  async list(f: Fetch, c: Conn): Promise<RemoteFile[]> {
    const b = davBase(c);
    const r = await f(davUrl(b, b.folder), { method: 'PROPFIND', headers: { authorization: b.auth, depth: '1', 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:getcontentlength/><d:getlastmodified/><d:resourcetype/><d:getcontenttype/></d:prop></d:propfind>' });
    if (r.status === 404) return [];
    await expectOk(r, 'Listing');
    const xml = await r.text();
    const out: RemoteFile[] = [];
    for (const resp of xmlAll(xml.replace(/<(\/?)[a-zA-Z0-9]+:/g, '<$1'), 'response')) {
      const href = decodeURIComponent(xmlOne(resp, 'href') ?? ''); const isDir = /<collection\s*\/>|<collection>/.test(resp);
      const nm = href.replace(/\/+$/, '').split('/').pop() ?? ''; if (!nm || href.replace(/\/+$/, '').endsWith(b.folder) && isDir) continue;
      out.push({ id: `${b.folder ? b.folder + '/' : ''}${nm}`, name: nm, size: Number(xmlOne(resp, 'getcontentlength') ?? 0), modified: xmlOne(resp, 'getlastmodified'), folder: isDir, mime: xmlOne(resp, 'getcontenttype') });
    }
    return out.filter((x) => !x.folder);
  },
  async get(f: Fetch, c: Conn, id: string): Promise<GetResult> {
    const b = davBase(c); if (b.folder && !cleanSeg(id).startsWith(b.folder + '/')) throw new ConnectorError('config', 'That file is outside the connected folder.');
    const r = await expectOk(await f(davUrl(b, id), { headers: { authorization: b.auth } }), 'Download');
    return { bytes: new Uint8Array(await r.arrayBuffer()), name: id.split('/').pop() ?? 'file', mime: r.headers.get('content-type') ?? 'application/octet-stream' };
  },
};

/* ------------------------------ OAuth providers ------------------------------ */
export const OAUTH = {
  google_drive: { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/drive.file', extra: { access_type: 'offline', prompt: 'consent' } },
  onedrive: { auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'Files.ReadWrite offline_access', extra: {} },
  dropbox: { auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token', scope: 'files.content.write files.content.read', extra: { token_access_type: 'offline' } },
  box: { auth: 'https://account.box.com/api/oauth2/authorize', token: 'https://api.box.com/oauth2/token', scope: '', extra: {} },
} as const;
type OAuthKey = keyof typeof OAUTH;

export function oauthAuthUrl(provider: string, app: OAuthApp, redirectUri: string, state: string): string {
  const p = OAUTH[provider as OAuthKey]; if (!p) throw new ConnectorError('config', 'This provider does not use sign-in.');
  const u = new URL(p.auth);
  u.searchParams.set('client_id', app.clientId); u.searchParams.set('redirect_uri', redirectUri); u.searchParams.set('response_type', 'code'); u.searchParams.set('state', state);
  if (p.scope) u.searchParams.set('scope', p.scope);
  for (const [k, v] of Object.entries(p.extra)) u.searchParams.set(k, v);
  return u.toString();
}
async function tokenCall(f: Fetch, provider: OAuthKey, app: OAuthApp, params: Record<string, string>): Promise<Record<string, string>> {
  const body = new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, ...params });
  const r = await f(OAUTH[provider].token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  if (!r.ok) throw new ConnectorError('auth', `Sign-in with the provider failed (HTTP ${r.status}). Reconnect the account.`);
  const j = await r.json() as Record<string, unknown>;
  const expires = Number(j.expires_in ?? 3600);
  return { access_token: String(j.access_token ?? ''), refresh_token: String(j.refresh_token ?? params.refresh_token ?? ''), expires_at: String(Math.floor(Date.now() / 1000) + expires - 60) };
}
export const oauthExchange = (f: Fetch, provider: string, app: OAuthApp, code: string, redirectUri: string) =>
  tokenCall(f, provider as OAuthKey, app, { grant_type: 'authorization_code', code, redirect_uri: redirectUri });

async function bearer(f: Fetch, c: Conn, app: OAuthApp): Promise<{ token: string; refreshed?: Refreshed }> {
  const p = c.provider as OAuthKey; if (!OAUTH[p]) throw new ConnectorError('config', 'Unknown provider.');
  if (c.secret.access_token && Number(c.secret.expires_at ?? 0) > Date.now() / 1000) return { token: c.secret.access_token };
  if (!c.secret.refresh_token) throw new ConnectorError('auth', 'This connection has no refresh token. Reconnect the account.');
  const s = await tokenCall(f, p, app, { grant_type: 'refresh_token', refresh_token: c.secret.refresh_token });
  return { token: s.access_token, refreshed: { secret: s } };
}
const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
const folderOf = (c: Conn) => cleanSeg(c.config.folder ?? '');

const GDOC = 'application/vnd.google-apps.document';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const multipartRelated = (meta: unknown, bytes: Uint8Array, mime: string) => {
  const b = 'cortexa' + Math.random().toString(16).slice(2);
  const head = enc.encode(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${b}--`);
  const out = new Uint8Array(head.length + bytes.length + tail.length); out.set(head, 0); out.set(bytes, head.length); out.set(tail, head.length + bytes.length);
  return { body: out, type: `multipart/related; boundary=${b}` };
};

type OAuthAdapter = {
  test(f: Fetch, t: string, c: Conn): Promise<void>;
  put(f: Fetch, t: string, c: Conn, name: string, bytes: Uint8Array, mime: string, opts?: { openAsGoogleDoc?: boolean }): Promise<PutResult>;
  list(f: Fetch, t: string, c: Conn): Promise<RemoteFile[]>;
  get(f: Fetch, t: string, c: Conn, id: string): Promise<GetResult>;
};
const H = (t: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${t}`, ...extra });

const OA: Record<OAuthKey, OAuthAdapter> = {
  google_drive: {
    async test(f, t) { await expectOk(await f('https://www.googleapis.com/drive/v3/about?fields=user', { headers: H(t) }), 'Google Drive check'); },
    async put(f, t, c, name, bytes, mime, opts) {
      const n = safeName(name); const asDoc = !!opts?.openAsGoogleDoc && (mime === DOCX || /\.docx$/i.test(n));
      const meta: Record<string, unknown> = { name: asDoc ? n.replace(/\.docx$/i, '') : n, ...(asDoc ? { mimeType: GDOC } : {}) };
      const m = multipartRelated(meta, bytes, mime || 'application/octet-stream');
      const r = await expectOk(await f('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', { method: 'POST', headers: H(t, { 'content-type': m.type }), body: m.body as BodyInit }), 'Upload');
      const j = await json(r); return { id: String(j.id), name: String(j.name ?? n), url: j.webViewLink ? String(j.webViewLink) : undefined };
    },
    async list(f, t) {
      const q = new URLSearchParams({ q: "trashed=false and mimeType != 'application/vnd.google-apps.folder'", fields: 'files(id,name,size,modifiedTime,mimeType)', orderBy: 'modifiedTime desc', pageSize: '100' });
      const j = await json(await expectOk(await f(`https://www.googleapis.com/drive/v3/files?${q}`, { headers: H(t) }), 'Listing'));
      return ((j.files as Record<string, unknown>[]) ?? []).map((x) => ({ id: String(x.id), name: String(x.name), size: x.size ? Number(x.size) : undefined, modified: x.modifiedTime ? String(x.modifiedTime) : undefined, folder: false, mime: x.mimeType ? String(x.mimeType) : undefined }));
    },
    async get(f, t, _c, id) {
      const meta = await json(await expectOk(await f(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=name,mimeType`, { headers: H(t) }), 'Download'));
      const isDoc = meta.mimeType === GDOC;
      const url = isDoc ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(DOCX)}` : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`;
      const r = await expectOk(await f(url, { headers: H(t) }), 'Download');
      return { bytes: new Uint8Array(await r.arrayBuffer()), name: isDoc ? `${meta.name}.docx` : String(meta.name), mime: isDoc ? DOCX : String(meta.mimeType ?? 'application/octet-stream') };
    },
  },
  onedrive: {
    async test(f, t) { await expectOk(await f('https://graph.microsoft.com/v1.0/me/drive?$select=id', { headers: H(t) }), 'OneDrive check'); },
    async put(f, t, c, name, bytes, mime) {
      const n = safeName(name); const fo = folderOf(c); const path = (fo ? fo + '/' : '') + n;
      const r = await expectOk(await f(`https://graph.microsoft.com/v1.0/me/drive/root:/${path.split('/').map(encodeURIComponent).join('/')}:/content`, { method: 'PUT', headers: H(t, { 'content-type': mime || 'application/octet-stream' }), body: bytes as BodyInit }), 'Upload');
      const j = await json(r); return { id: String(j.id), name: n, url: j.webUrl ? String(j.webUrl) : undefined };
    },
    async list(f, t, c) {
      const fo = folderOf(c);
      const url = fo ? `https://graph.microsoft.com/v1.0/me/drive/root:/${fo.split('/').map(encodeURIComponent).join('/')}:/children?$top=200` : 'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=200';
      const r = await f(url, { headers: H(t) }); if (r.status === 404) return [];
      const j = await json(await expectOk(r, 'Listing'));
      return ((j.value as Record<string, unknown>[]) ?? []).filter((x) => !x.folder).map((x) => ({ id: String(x.id), name: String(x.name), size: Number(x.size ?? 0), modified: x.lastModifiedDateTime ? String(x.lastModifiedDateTime) : undefined, folder: false }));
    },
    async get(f, t, _c, id) {
      const meta = await json(await expectOk(await f(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}?$select=name,file`, { headers: H(t) }), 'Download'));
      const r = await expectOk(await f(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(id)}/content`, { headers: H(t) }), 'Download');
      return { bytes: new Uint8Array(await r.arrayBuffer()), name: String(meta.name), mime: String((meta.file as Record<string, unknown> | undefined)?.mimeType ?? 'application/octet-stream') };
    },
  },
  dropbox: {
    async test(f, t) { await expectOk(await f('https://api.dropboxapi.com/2/users/get_current_account', { method: 'POST', headers: H(t) }), 'Dropbox check'); },
    async put(f, t, c, name, bytes) {
      const n = safeName(name); const fo = folderOf(c); const path = '/' + (fo ? fo + '/' : '') + n;
      const r = await expectOk(await f('https://content.dropboxapi.com/2/files/upload', { method: 'POST', headers: H(t, { 'content-type': 'application/octet-stream', 'dropbox-api-arg': JSON.stringify({ path, mode: 'add', autorename: true, mute: true }) }), body: bytes as BodyInit }), 'Upload');
      const j = await json(r); return { id: String(j.path_display ?? path), name: String(j.name ?? n) };
    },
    async list(f, t, c) {
      const fo = folderOf(c);
      const r = await f('https://api.dropboxapi.com/2/files/list_folder', { method: 'POST', headers: H(t, { 'content-type': 'application/json' }), body: JSON.stringify({ path: fo ? '/' + fo : '', limit: 200 }) });
      if (r.status === 409) return [];
      const j = await json(await expectOk(r, 'Listing'));
      return ((j.entries as Record<string, unknown>[]) ?? []).filter((x) => x['.tag'] === 'file').map((x) => ({ id: String(x.path_display), name: String(x.name), size: Number(x.size ?? 0), modified: x.server_modified ? String(x.server_modified) : undefined, folder: false }));
    },
    async get(f, t, c, id) {
      const fo = folderOf(c); if (fo && !id.toLowerCase().startsWith('/' + fo.toLowerCase() + '/')) throw new ConnectorError('config', 'That file is outside the connected folder.');
      const r = await expectOk(await f('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: H(t, { 'dropbox-api-arg': JSON.stringify({ path: id }) }) }), 'Download');
      return { bytes: new Uint8Array(await r.arrayBuffer()), name: id.split('/').pop() ?? 'file', mime: 'application/octet-stream' };
    },
  },
  box: {
    async test(f, t) { await expectOk(await f('https://api.box.com/2.0/users/me?fields=id', { headers: H(t) }), 'Box check'); },
    async put(f, t, c, name, bytes, mime) {
      const parent = await boxFolderId(f, t, folderOf(c)); const n = safeName(name);
      const b = 'cortexa' + Math.random().toString(16).slice(2);
      const head = enc.encode(`--${b}\r\nContent-Disposition: form-data; name="attributes"\r\n\r\n${JSON.stringify({ name: n, parent: { id: parent } })}\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="${n.replace(/"/g, '')}"\r\nContent-Type: ${mime || 'application/octet-stream'}\r\n\r\n`);
      const tail = enc.encode(`\r\n--${b}--`);
      const body = new Uint8Array(head.length + bytes.length + tail.length); body.set(head, 0); body.set(bytes, head.length); body.set(tail, head.length + bytes.length);
      const r = await expectOk(await f('https://upload.box.com/api/2.0/files/content', { method: 'POST', headers: H(t, { 'content-type': `multipart/form-data; boundary=${b}` }), body: body as BodyInit }), 'Upload');
      const j = await json(r); const e = (j.entries as Record<string, unknown>[] | undefined)?.[0];
      return { id: String(e?.id ?? ''), name: String(e?.name ?? n) };
    },
    async list(f, t, c) {
      const parent = await boxFolderId(f, t, folderOf(c), false); if (!parent) return [];
      const j = await json(await expectOk(await f(`https://api.box.com/2.0/folders/${parent}/items?limit=200&fields=id,name,size,modified_at,type`, { headers: H(t) }), 'Listing'));
      return ((j.entries as Record<string, unknown>[]) ?? []).filter((x) => x.type === 'file').map((x) => ({ id: String(x.id), name: String(x.name), size: Number(x.size ?? 0), modified: x.modified_at ? String(x.modified_at) : undefined, folder: false }));
    },
    async get(f, t, _c, id) {
      const meta = await json(await expectOk(await f(`https://api.box.com/2.0/files/${encodeURIComponent(id)}?fields=name`, { headers: H(t) }), 'Download'));
      const r = await expectOk(await f(`https://api.box.com/2.0/files/${encodeURIComponent(id)}/content`, { headers: H(t) }), 'Download');
      return { bytes: new Uint8Array(await r.arrayBuffer()), name: String(meta.name), mime: 'application/octet-stream' };
    },
  },
};
async function boxFolderId(f: Fetch, t: string, folder: string, create = true): Promise<string> {
  let parent = '0';
  for (const seg of folder.split('/').filter(Boolean)) {
    const items = await json(await expectOk(await f(`https://api.box.com/2.0/folders/${parent}/items?limit=1000&fields=id,name,type`, { headers: H(t) }), 'Folder lookup'));
    const hit = ((items.entries as Record<string, unknown>[]) ?? []).find((x) => x.type === 'folder' && String(x.name).toLowerCase() === seg.toLowerCase());
    if (hit) { parent = String(hit.id); continue; }
    if (!create) return '';
    const made = await json(await expectOk(await f('https://api.box.com/2.0/folders', { method: 'POST', headers: H(t, { 'content-type': 'application/json' }), body: JSON.stringify({ name: seg, parent: { id: parent } }) }), 'Creating the folder'));
    parent = String(made.id);
  }
  return parent;
}

/* ------------------------------ Public entry points ------------------------------ */
export const MAX_BYTES = 15 * 1024 * 1024;

export async function runConnector<T>(f: Fetch, c: Conn, app: OAuthApp | undefined, op: (a: { test: () => Promise<void>; put: (n: string, b: Uint8Array, m: string, o?: { openAsGoogleDoc?: boolean }) => Promise<PutResult>; list: () => Promise<RemoteFile[]>; get: (id: string) => Promise<GetResult> }) => Promise<T>): Promise<{ result: T; refreshed?: Refreshed }> {
  const def = providerDef(c.provider); if (!def) throw new ConnectorError('config', 'Unknown provider.');
  if (def.adapter === 's3') return { result: await op({ test: () => s3.test(f, c), put: (n, b, m) => s3.put(f, c, n, b, m), list: () => s3.list(f, c), get: (id) => s3.get(f, c, id) }) };
  if (def.adapter === 'webdav') return { result: await op({ test: () => dav.test(f, c), put: (n, b, m) => dav.put(f, c, n, b, m), list: () => dav.list(f, c), get: (id) => dav.get(f, c, id) }) };
  if (!app?.clientId || !app.clientSecret) throw new ConnectorError('config', `${def.name} sign-in is not configured on this CORTEXA server yet (the platform operator must register an application with the provider).`);
  const { token, refreshed } = await bearer(f, c, app); const a = OA[c.provider as OAuthKey];
  return { result: await op({ test: () => a.test(f, token, c), put: (n, b, m, o) => a.put(f, token, c, n, b, m, o), list: () => a.list(f, token, c), get: (id) => a.get(f, token, c, id) }), refreshed };
}

/* ------------------------------ Secret encryption (AES-GCM) ------------------------------ */
const b64 = (u: Uint8Array) => {
  // chunked: spreading a multi-megabyte array into one call overflows the stack
  let out = ''; for (let i = 0; i < u.length; i += 0x8000) out += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(out);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
async function aesKey(keyB64: string) {
  let raw: Uint8Array; try { raw = unb64(keyB64); } catch { throw new ConnectorError('config', 'The storage encryption key must be 32 bytes, base64 encoded.'); }
  if (raw.length !== 32) throw new ConnectorError('config', 'The storage encryption key must be 32 bytes, base64 encoded.');
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
/** The connection id is bound in as additional data, so a secret copied onto another connection cannot be decrypted. */
export async function encryptSecret(keyB64: string, connectionId: string, secret: Record<string, string>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(connectionId) }, await aesKey(keyB64), enc.encode(JSON.stringify(secret))));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function decryptSecret(keyB64: string, connectionId: string, blob: string): Promise<Record<string, string>> {
  const [v, iv, ct] = blob.split('.'); if (v !== 'v1' || !iv || !ct) throw new ConnectorError('config', 'The stored credentials are unreadable. Reconnect the account.');
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource, additionalData: enc.encode(connectionId) }, await aesKey(keyB64), unb64(ct) as BufferSource))); }
  catch { throw new ConnectorError('config', 'The stored credentials could not be decrypted. Reconnect the account.'); }
}
/** Signed, expiring OAuth state so a callback cannot be forged or replayed after ten minutes. */
export async function signState(keyB64: string, payload: Record<string, string>): Promise<string> {
  const body = btoa(JSON.stringify({ ...payload, exp: String(Math.floor(Date.now() / 1000) + 600) })).replace(/=/g, '');
  return `${body}.${hex(await hmac(unb64(keyB64), body))}`;
}
export async function verifyState(keyB64: string, state: string): Promise<Record<string, string>> {
  const [body, sig] = state.split('.'); if (!body || !sig || hex(await hmac(unb64(keyB64), body)) !== sig) throw new ConnectorError('auth', 'The sign-in link is not valid.');
  const p = JSON.parse(atob(body)) as Record<string, string>; if (Number(p.exp) < Date.now() / 1000) throw new ConnectorError('auth', 'The sign-in link has expired. Start again.');
  return p;
}
export { b64 as toBase64, unb64 as fromBase64 };
