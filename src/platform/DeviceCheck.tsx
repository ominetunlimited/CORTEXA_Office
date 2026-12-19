import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { platform } from './index';
import { buildReport, runChecks, type CheckEnv, type CheckResult, type KV } from './check';

/* Standalone page: no account, no workspace, no data leaves the device unless the tester copies the report. */

function idbKv(): KV | null {
  if (typeof indexedDB === 'undefined') return null;
  const open = () => new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('cortexa-device-check', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((res, rej) => { const tx = db.transaction('kv', mode); const rq = f(tx.objectStore('kv')); tx.oncomplete = () => res(rq.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
    } finally { db.close(); }
  };
  return {
    put: async (k, v) => { await run('readwrite', (s) => s.put(v, k)); },
    get: async (k) => (await run('readonly', (s) => s.get(k))) as Uint8Array | undefined,
    keys: async () => (await run('readonly', (s) => s.getAllKeys())) as string[],
    remove: async (k) => { await run('readwrite', (s) => s.delete(k)); },
  };
}

function liveEnv(): CheckEnv {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim();
  const nav = navigator as Navigator & { storage?: StorageManager };
  let local: Storage | null = null;
  try { local = window.localStorage; } catch { local = null; }
  return {
    platform: platform(), userAgent: navigator.userAgent, online: navigator.onLine, kv: idbKv(), local,
    storage: nav.storage ? { persisted: () => nav.storage!.persisted(), persist: () => nav.storage!.persist(), estimate: () => nav.storage!.estimate() } : undefined,
    subtle: window.crypto?.subtle, hasServiceWorker: 'serviceWorker' in navigator, swControlled: !!navigator.serviceWorker?.controller,
    hasNotification: 'Notification' in window, notificationPermission: 'Notification' in window ? Notification.permission : undefined,
    hasPushManager: 'PushManager' in window, hasWebAuthn: 'PublicKeyCredential' in window,
    platformAuthenticator: 'PublicKeyCredential' in window ? () => PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() : undefined,
    hasGetUserMedia: !!navigator.mediaDevices?.getUserMedia, enumerateDevices: navigator.mediaDevices?.enumerateDevices ? () => navigator.mediaDevices.enumerateDevices() : undefined,
    reachBackend: url && key ? async () => { const r = await fetch(`${url}/auth/v1/health`, { headers: { apikey: key } }); return { ok: r.ok, status: r.status }; } : undefined,
    now: () => Date.now(),
  };
}

const CHIP: Record<CheckResult['status'], string> = {
  pass: 'bg-moss-100 text-moss-700', fail: 'bg-clay-100 text-clay-700', unsupported: 'bg-clay-50 text-clay-700', info: 'bg-steel-50 text-steel-700', manual: 'bg-steel-50 text-steel-700',
};
const WORD: Record<CheckResult['status'], string> = { pass: 'Works', fail: 'Problem', unsupported: 'Not available', info: 'Info', manual: 'Manual' };

export default function DeviceCheck() {
  const [results, setResults] = useState<CheckResult[] | null>(null);
  const [manual, setManual] = useState<Record<string, string>>({});
  const [cam, setCam] = useState<'' | 'trying'>('');
  const [note, setNote] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const envRef = useRef<CheckEnv>(liveEnv());
  const p = platform();

  const run = useCallback(async () => { setResults(null); envRef.current = liveEnv(); setResults(await runChecks(envRef.current)); }, []);
  useEffect(() => { document.title = 'Device check | CORTEXA Office'; void run(); }, [run]);

  const set = (k: string, v: string) => setManual((m) => ({ ...m, [k]: v }));
  const saveTest = () => {
    const blob = new Blob(['CORTEXA device check file. If you can find this file on your device, saving works.\n'], { type: 'text/plain' });
    const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = 'cortexa-device-check.txt';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    set('save_file', 'tried, waiting for your answer');
  };
  const linkTest = () => { window.open('https://cortexa-office-topaz.vercel.app/', '_blank', 'noopener'); set('open_link', 'tried, waiting for your answer'); };
  const camTest = async () => {
    setCam('trying');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
      set('camera', 'opened'); setTimeout(() => { s.getTracks().forEach((t) => t.stop()); if (video.current) video.current.srcObject = null; setCam(''); }, 4000);
    } catch (e) { set('camera', `failed: ${(e as Error).name}`); setCam(''); }
  };
  const report = results ? JSON.stringify(buildReport(envRef.current, results, manual), null, 2) : '';
  const copy = async () => { try { await navigator.clipboard.writeText(report); setNote('Report copied. Paste it into the chat.'); } catch { setNote('Copying is blocked here. Select the text below and copy it, or use Download.'); } };
  const download = () => { const u = URL.createObjectURL(new Blob([report], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = 'cortexa-device-report.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); set('download_report', 'tried'); };
  const Ask = ({ k, label }: { k: string; label: string }) => (
    <div className="flex flex-wrap items-center gap-2 mt-2" role="group" aria-label={label}>
      <span className="text-[12px] text-ink-soft">{label}</span>
      {['Yes', 'No', 'Not sure'].map((v) => <button key={v} className={manual[k] === v ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'} onClick={() => set(k, v)}>{v}</button>)}
    </div>
  );

  return (
    <div className="min-h-screen bg-paper p-5 flex justify-center">
      <main id="main-content" className="w-full max-w-[720px] space-y-4">
        <BrandHorizontalAuto height={30} />
        <header>
          <h1 className="font-display font-extrabold text-[24px] tracking-[-0.03em]">Device check</h1>
          <p className="text-[13px] text-ink-soft mt-1">Running in: <b>{p.shell}</b> on <b>{p.os}</b> ({p.engine}). These tests run on this device only. Nothing is sent anywhere unless you copy the report yourself.</p>
        </header>

        <section className="card p-5" aria-labelledby="auto-h">
          <div className="flex items-center justify-between gap-3">
            <h2 id="auto-h" className="font-display font-bold text-[15px]">Automatic checks</h2>
            <button className="btn-ghost btn-sm" onClick={() => void run()} disabled={!results}>Run again</button>
          </div>
          <ul className="mt-3 divide-y divide-line" aria-live="polite">
            {!results && <li className="py-3 text-[13px] text-ink-faint" role="status">Running…</li>}
            {results?.map((r) => (
              <li key={r.id} className="py-2.5 flex gap-3 items-start">
                <span className={`chip shrink-0 ${CHIP[r.status]}`}>{WORD[r.status]}</span>
                <div className="min-w-0"><p className="text-[13px] font-semibold text-ink">{r.label}</p><p className="text-[12.5px] text-ink-soft">{r.detail}</p></div>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5" aria-labelledby="man-h">
          <h2 id="man-h" className="font-display font-bold text-[15px]">Tests that need you</h2>
          <div className="mt-3 space-y-4">
            <div>
              <p className="text-[13px] font-semibold">1. Saving a file</p>
              <button className="btn-ghost btn-sm mt-1" onClick={saveTest}>Save a test file</button>
              <Ask k="save_file_result" label="Did a file save, or did a save window appear?" />
            </div>
            <div>
              <p className="text-[13px] font-semibold">2. Opening a web link</p>
              <button className="btn-ghost btn-sm mt-1" onClick={linkTest}>Open the CORTEXA website</button>
              <Ask k="open_link_result" label="Did it open in your browser?" />
            </div>
            <div>
              <p className="text-[13px] font-semibold">3. Camera</p>
              <button className="btn-ghost btn-sm mt-1" onClick={() => void camTest()} disabled={cam === 'trying'}>{cam === 'trying' ? 'Camera on for 4 seconds…' : 'Try the camera'}</button>
              <video ref={video} className="mt-2 max-h-40 rounded-md bg-ink/5" muted playsInline aria-label="Camera preview" />
              {manual.camera && <p className="text-[12px] text-ink-soft mt-1">Result: {manual.camera}</p>}
            </div>
            <div>
              <p className="text-[13px] font-semibold">4. Closing and reopening</p>
              <p className="text-[12.5px] text-ink-soft">Close the app completely (not just minimise it), open it again, and run the automatic checks once more. The "Saved data survives" line is the test. Do it again after a restart of the device.</p>
            </div>
          </div>
        </section>

        <section className="card p-5" aria-labelledby="rep-h">
          <h2 id="rep-h" className="font-display font-bold text-[15px]">Report</h2>
          <p className="text-[12.5px] text-ink-soft mt-1">It holds the results above and your answers. It does not hold any account or workspace data.</p>
          <div className="flex flex-wrap gap-2 mt-3"><button className="btn-primary btn-sm" onClick={() => void copy()} disabled={!results}>Copy report</button><button className="btn-ghost btn-sm" onClick={download} disabled={!results}>Download report</button></div>
          {note && <p className="text-[12.5px] text-ink-soft mt-2" role="status">{note}</p>}
          <textarea readOnly className="input mt-3 font-mono text-[11px] h-40" value={report} aria-label="Report text" />
        </section>

        <button className="btn-ghost" onClick={() => { window.location.hash = '#app'; window.location.reload(); }}>Open CORTEXA</button>
      </main>
    </div>
  );
}
