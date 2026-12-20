import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BridgeError, BridgeSession, findBridge, loopbackPermission, type BridgeCaps, type BridgeDevice, type ColorMode, type Found, type Source } from '../../scan/bridge';
import { IcScan, IcCheck } from '../../components/icons';

/* Direct scanner use on desktop computers, through the CORTEXA Scan Bridge. */
type State =
  | { k: 'looking' } | { k: 'absent' } | { k: 'ask' } | { k: 'denied' }
  | { k: 'pair'; found: Found; err?: string }
  | { k: 'ready'; session: BridgeSession };

const COLOR_LABEL: Record<ColorMode, string> = { color: 'Colour', gray: 'Greyscale', bw: 'Black and white' };

export function ScannerPanel({ onPages }: { onPages: (items: { blob: Blob; name: string }[]) => void | Promise<void> }) {
  const [st, setSt] = useState<State>({ k: 'looking' }); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const [devs, setDevs] = useState<BridgeDevice[]>([]); const [devId, setDevId] = useState(''); const [caps, setCaps] = useState<BridgeCaps | null>(null);
  const [source, setSource] = useState<Source>('flatbed'); const [color, setColor] = useState<ColorMode>('color'); const [dpi, setDpi] = useState(300); const [duplex, setDuplex] = useState(false);
  const [showAdd, setShowAdd] = useState(false); const [addr, setAddr] = useState(''); const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState(''); const [got, setGot] = useState(0); const [scanning, setScanning] = useState(false); const ac = useRef<AbortController | null>(null);

  const connect = useCallback(async (userAction = false) => {
    setSt({ k: 'looking' }); setMsg('');
    // The browser asks the person before a web page may reach programs on their own computer. Do not trigger that question on page load.
    const perm = await loopbackPermission();
    if (perm === 'denied') { setSt({ k: 'denied' }); return; }
    if (perm === 'prompt' && !userAction) { setSt({ k: 'ask' }); return; }
    const f = await findBridge();
    if (!f) { setSt((await loopbackPermission()) === 'denied' ? { k: 'denied' } : { k: 'absent' }); return; } // the person may have just chosen Block
    const s = BridgeSession.resume(f); if (!s) { setSt({ k: 'pair', found: f }); return; }
    try { const d = await s.devices(); setDevs(d); setDevId(d[0]?.id || ''); setSt({ k: 'ready', session: s }); } catch { setSt({ k: 'pair', found: f }); }
  }, []);
  useEffect(() => { void connect(false); }, [connect]);
  useEffect(() => () => ac.current?.abort(), []); // closing the panel stops a scan in progress; pages already received are kept

  useEffect(() => {
    if (st.k !== 'ready' || !devId) { setCaps(null); return; } let dead = false;
    st.session.capabilities(devId).then((c) => { if (dead) return; setCaps(c); setSource(c.defaults.source); setColor(c.defaults.color); setDpi(c.defaults.dpi); setDuplex(false); }).catch((e: Error) => { if (!dead) { setCaps(null); setMsg(e.message); } });
    return () => { dead = true; };
  }, [st, devId]);

  const doPair = async () => {
    if (st.k !== 'pair') return; setBusy(true);
    try { const s = await BridgeSession.pair(st.found, code); const d = await s.devices(); setDevs(d); setDevId(d[0]?.id || ''); setCode(''); setSt({ k: 'ready', session: s }); }
    catch (e) { setSt({ k: 'pair', found: st.found, err: e instanceof BridgeError ? e.message : 'Pairing failed. Try again.' }); } finally { setBusy(false); }
  };
  const addScanner = async () => {
    if (st.k !== 'ready' || !addr.trim()) return; setAdding(true); setMsg('');
    try { const d = await st.session.addScanner(addr.trim()); setDevs(await st.session.devices()); setDevId(d.id); setAddr(''); setShowAdd(false); setMsg(`${d.name} was added.`); }
    catch (e) { setMsg((e as Error).message); } finally { setAdding(false); }
  };
  const refresh = async () => { if (st.k !== 'ready') return; try { const d = await st.session.devices(); setDevs(d); if (!d.find((x) => x.id === devId)) setDevId(d[0]?.id || ''); setMsg(d.length ? '' : 'No scanners found.'); } catch (e) { setMsg((e as Error).message); } };

  const scan = async () => {
    if (st.k !== 'ready' || !devId || !caps) return; ac.current = new AbortController(); setScanning(true); setGot(0); setMsg('Scanning. Keep the paper still.');
    const pages: { blob: Blob; name: string }[] = [];
    try {
      const n = await st.session.scan({ deviceId: devId, source, color, dpi, duplex }, (blob, i) => { setGot(i); pages.push({ blob, name: `Scanner page ${i}` }); }, ac.current.signal);
      await onPages(pages); setMsg(`${n} ${n === 1 ? 'page' : 'pages'} added.`);
    } catch (e) {
      if (pages.length) await onPages(pages);
      setMsg((e as Error).name === 'AbortError' ? (pages.length ? `Stopped. ${pages.length} ${pages.length === 1 ? 'page was' : 'pages were'} kept.` : 'Scan cancelled.') : (e as Error).message);
      if (e instanceof BridgeError && e.status === 401) void connect(true);
    } finally { setScanning(false); ac.current = null; }
  };

  const sel = 'input min-h-[44px] w-full';
  return (
    <div className="grid gap-3" aria-live="polite">
      <div className="flex items-center gap-2 font-bold"><IcScan size={22} /> Desktop scanner</div>
      {st.k === 'looking' && <p className="text-sm text-ink-soft">Looking for the CORTEXA Scan Bridge on this computer…</p>}
      {st.k === 'ask' && (<>
        <p className="text-sm text-ink-soft">To use a scanner on this computer, CORTEXA Scan talks to the CORTEXA Scan Bridge, a small program installed here. Your browser will ask whether this site may connect to devices on your computer. Choose Allow.</p>
        <div><button className="btn-primary min-h-[44px]" onClick={() => void connect(true)}>Connect to my scanner</button></div>
      </>)}
      {st.k === 'denied' && (<>
        <p role="alert" className="text-sm text-red-700">Your browser is blocking this site from reaching devices on your computer, so the scanner cannot be used.</p>
        <p className="text-sm text-ink-soft">To allow it, open the site settings in your browser (the icon beside the address), find Local network or Loopback network, and set it to Allow for this site. Then try again.</p>
        <div><button className="btn-ghost min-h-[44px]" onClick={() => void connect(true)}>Try again</button></div>
      </>)}
      {st.k === 'absent' && (<>
        <p className="text-sm text-ink-soft">The CORTEXA Scan Bridge was not found. It is a small program that lets this page use a scanner or printer connected to this computer or to your office network. Ask your administrator to install it on this computer and to allow this site. If it is installed, make sure it is running and, if your browser asks, allow this site to connect to devices on your computer.</p>
        <p className="text-xs text-ink-soft">Meanwhile, scan to a folder with your scanner software and use Import images.</p>
        <div><button className="btn-ghost min-h-[44px]" onClick={() => void connect(true)}>Look again</button></div>
      </>)}
      {st.k === 'pair' && (<>
        <p className="text-sm text-ink-soft">The bridge is running. To connect, enter the six-digit pairing code. To see it, open <b>CORTEXA Scan pairing code</b> from your Start menu or Applications, or type <span className="font-mono">{st.found.base.replace('http://', '')}/pair</span> into your browser's address bar.</p>
        <div className="flex flex-wrap gap-2 items-end">
          <label className="text-xs font-semibold">Pairing code<input className="input block min-h-[44px] w-40 text-lg tracking-widest" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && code.replace(/\s/g, '').length === 6) void doPair(); }} aria-describedby="pairerr" /></label>
          <button className="btn-primary min-h-[44px]" disabled={busy || code.replace(/\s/g, '').length !== 6} onClick={() => void doPair()}>{busy ? 'Connecting…' : 'Connect'}</button>
        </div>
        {st.err && <p id="pairerr" role="alert" className="text-sm text-red-700">{st.err}</p>}
      </>)}
      {st.k === 'ready' && (<>
        {devs.length === 0 ? <p className="text-sm text-ink-soft">The bridge is connected but found no scanners yet. USB scanners appear on their own. For a network scanner or printer, add its address below.</p> : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold sm:col-span-2">Scanner<select className={sel} value={devId} onChange={(e) => { setDevId(e.target.value); setMsg(''); }} disabled={scanning}>{devs.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.connection})</option>)}</select></label>
            {caps && (<>
              <label className="text-xs font-semibold">Paper<select className={sel} value={source} onChange={(e) => { setSource(e.target.value as Source); if (e.target.value !== 'feeder') setDuplex(false); }} disabled={scanning}>{caps.sources.map((s) => <option key={s} value={s}>{s === 'flatbed' ? 'Glass (one page)' : 'Document feeder (many pages)'}</option>)}</select></label>
              <label className="text-xs font-semibold">Colour<select className={sel} value={color} onChange={(e) => setColor(e.target.value as ColorMode)} disabled={scanning}>{caps.colorModes.map((c) => <option key={c} value={c}>{COLOR_LABEL[c]}</option>)}</select></label>
              <label className="text-xs font-semibold">Resolution<select className={sel} value={dpi} onChange={(e) => setDpi(+e.target.value)} disabled={scanning}>{caps.resolutions.map((r) => <option key={r} value={r}>{r} dpi{r === 300 ? ' (recommended)' : ''}</option>)}</select></label>
              {caps.duplex && source === 'feeder' && <label className="text-xs font-semibold flex items-center gap-2 min-h-[44px] self-end"><input type="checkbox" className="w-5 h-5" checked={duplex} onChange={(e) => setDuplex(e.target.checked)} disabled={scanning} /> Both sides of each sheet</label>}
            </>)}
            <div className="sm:col-span-2 flex flex-wrap gap-2">
              {!scanning ? <button className="btn-primary min-h-[44px]" onClick={() => void scan()} disabled={!caps}>Scan</button> : <button className="btn-ghost min-h-[44px]" onClick={() => ac.current?.abort()}>Stop</button>}
              <button className="btn-ghost min-h-[44px]" onClick={() => void refresh()} disabled={scanning}>Refresh list</button>
              <button className="btn-ghost min-h-[44px]" onClick={() => setShowAdd((v) => !v)} disabled={scanning} aria-expanded={showAdd}>Add a network scanner</button>
              <button className="btn-ghost min-h-[44px]" onClick={async () => { await st.session.disconnect(); void connect(true); }} disabled={scanning}>Disconnect</button>
            </div>
          </div>
        )}
        {(showAdd || devs.length === 0) && (
          <div className="grid gap-2 rounded-lg border border-line p-3">
            <label className="text-xs font-semibold">Scanner or printer address
              <input className="input block min-h-[44px] w-full mt-1" value={addr} placeholder="192.168.1.50" onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addScanner(); }} autoComplete="off" spellCheck={false} />
            </label>
            <p className="text-xs text-ink-soft">Find the address on the scanner's screen or settings page, or ask your administrator. USB scanners connected to this computer are found automatically. Only scanners on this computer or your office network can be added.</p>
            <div><button className="btn-primary min-h-[44px]" disabled={adding || !addr.trim()} onClick={() => void addScanner()}>{adding ? 'Checking…' : 'Add scanner'}</button></div>
          </div>
        )}
        <p className="text-xs text-ink-soft flex items-center gap-1"><IcCheck size={13} /> Connected to the bridge. Scans go to this page only. The bridge keeps no copy.</p>
      </>)}
      {scanning && <p role="status" className="text-sm">Pages received: {got}</p>}
      {msg && <p role="status" className="text-sm">{msg}</p>}
    </div>
  );
}
