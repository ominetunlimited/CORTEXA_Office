/* CORTEXA Scan Bridge client. Talks to the small helper program on the person's own computer (127.0.0.1) so the browser can use
   desktop and network scanners. Everything here is optional: without the bridge, Scan still works through the camera and file import. */

export const BRIDGE_PORTS = [47631, 47632, 47633, 47634, 47635];
const STORE = 'cortexa.scan.bridge';

export interface BridgeHealth { ok: boolean; name: string; version: string; protocol: number; instanceId: string; os: string }
export interface BridgeDevice { id: string; name: string; kind: 'escl' | 'sane' | 'wia'; connection: string }
export type Source = 'flatbed' | 'feeder'; export type ColorMode = 'color' | 'gray' | 'bw';
export interface BridgeCaps { sources: Source[]; duplex: boolean; colorModes: ColorMode[]; resolutions: number[]; defaults: { dpi: number; color: ColorMode; source: Source } }
export interface ScanRequest { deviceId: string; source: Source; color: ColorMode; dpi: number; duplex: boolean }
export class BridgeError extends Error { code: string; status?: number; constructor(code: string, message: string, status?: number) { super(message); this.code = code; this.status = status; } }

export interface Found { base: string; health: BridgeHealth }
interface Saved { instanceId: string; token: string; expiresAt: string }

const readSaved = (): Saved | null => { try { const s = JSON.parse(localStorage.getItem(STORE) || 'null') as Saved | null; return s && new Date(s.expiresAt).getTime() > Date.now() ? s : null; } catch { return null; } };
const writeSaved = (s: Saved | null) => { try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE); } catch { /* private mode: the person pairs again next time */ } };

/** Browsers that enforce local-network permission take this hint. Others ignore it. */
const net = (init: RequestInit): RequestInit => ({ ...init, cache: 'no-store', targetAddressSpace: 'loopback' } as RequestInit);

/** Whether this browser will let the page talk to a program on the person's own computer.
    'prompt' means the browser will ask, so the first request should follow a button press, not page load.
    'unsupported' covers browsers without this permission and pages served from this computer itself. */
export async function loopbackPermission(): Promise<'granted' | 'prompt' | 'denied' | 'unsupported'> {
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return 'unsupported';
  try { const r = await navigator.permissions.query({ name: 'loopback-network' as PermissionName }); return r.state as 'granted' | 'prompt' | 'denied'; } catch { return 'unsupported'; }
}

/** Looks for the bridge on its small range of ports. Returns null if nothing answers. */
export async function findBridge(): Promise<Found | null> {
  const tries = BRIDGE_PORTS.map(async (p) => {
    const base = `http://127.0.0.1:${p}`;
    const r = await fetch(`${base}/v1/health`, net({ signal: AbortSignal.timeout(1500) }));
    const health = (await r.json()) as BridgeHealth; if (!r.ok || !health.ok || health.protocol !== 1) throw new Error('not the bridge');
    return { base, health };
  });
  return new Promise<Found | null>((resolve) => { let left = tries.length; for (const t of tries) t.then(resolve, () => { if (--left === 0) resolve(null); }); }); // first port that answers wins
}

async function call<T>(f: Found, path: string, opts: { method?: string; body?: unknown; token?: string; signal?: AbortSignal; raw?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {}; if (opts.token) headers.Authorization = `Bearer ${opts.token}`; if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let r: Response;
  try { r = await fetch(f.base + path, net({ method: opts.method || 'GET', headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: opts.signal })); }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new BridgeError('unreachable', 'The scanner bridge stopped answering. Check that it is still running on this computer.'); }
  if (!r.ok) { let m = 'The scanner bridge reported a problem.'; let c = 'error'; try { const j = await r.json(); m = j.error?.message || m; c = j.error?.code || c; } catch { /* not json */ } if (r.status === 401) writeSaved(null); throw new BridgeError(c, m, r.status); }
  return (opts.raw ? await r.blob() : await r.json()) as T;
}

export class BridgeSession {
  constructor(public found: Found, private token: string) {}
  static resume(f: Found): BridgeSession | null { const s = readSaved(); return s && s.instanceId === f.health.instanceId ? new BridgeSession(f, s.token) : null; }
  static async pair(f: Found, code: string): Promise<BridgeSession> {
    const deviceName = (navigator.platform || 'Browser').slice(0, 40);
    const r = await call<{ token: string; expiresAt: string; instanceId: string }>(f, '/v1/pair', { method: 'POST', body: { code: code.replace(/\s+/g, ''), deviceName } });
    writeSaved({ instanceId: r.instanceId, token: r.token, expiresAt: r.expiresAt }); return new BridgeSession(f, r.token);
  }
  devices = () => call<{ devices: BridgeDevice[] }>(this.found, '/v1/devices', { token: this.token }).then((r) => r.devices);
  addScanner = (address: string, name?: string) => call<{ device: BridgeDevice }>(this.found, '/v1/devices/escl', { method: 'POST', body: { address, name }, token: this.token }).then((r) => r.device);
  capabilities = (id: string) => call<BridgeCaps>(this.found, `/v1/devices/${encodeURIComponent(id)}/capabilities`, { token: this.token });
  async disconnect() { try { await call(this.found, '/v1/pair', { method: 'DELETE', token: this.token }); } catch { /* already gone */ } writeSaved(null); }

  /** Runs a scan. onPage is called once per page, in order, as each arrives. Aborting cancels the scan on the scanner. */
  async scan(req: ScanRequest, onPage: (blob: Blob, n: number) => void, signal?: AbortSignal): Promise<number> {
    const { jobId } = await call<{ jobId: string }>(this.found, '/v1/jobs', { method: 'POST', body: req, token: this.token, signal });
    let got = 0;
    const cancel = () => { void call(this.found, `/v1/jobs/${jobId}`, { method: 'DELETE', token: this.token }).catch(() => undefined); };
    try {
      for (;;) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const j = await call<{ state: string; error: { message: string; code: string } | null; pages: { n: number }[] }>(this.found, `/v1/jobs/${jobId}`, { token: this.token, signal });
        for (const p of j.pages) if (p.n > got) { onPage(await call<Blob>(this.found, `/v1/jobs/${jobId}/pages/${p.n}`, { token: this.token, signal, raw: true }), p.n); got = p.n; }
        if (j.state === 'error') throw new BridgeError(j.error?.code || 'scanner', j.error?.message || 'The scan failed.');
        if (j.state === 'cancelled') throw new DOMException('Cancelled', 'AbortError');
        if (j.state === 'done' && j.pages.every((p) => p.n <= got)) break;
        await new Promise((res) => setTimeout(res, 350));
      }
      return got;
    } catch (e) { if (signal?.aborted || (e as Error).name === 'AbortError') cancel(); throw e; }
    finally { cancel(); } // the bridge wipes the job as soon as the pages are collected
  }
}
