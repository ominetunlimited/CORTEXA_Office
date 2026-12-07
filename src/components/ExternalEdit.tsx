import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { Modal, Field } from './ui';
import * as xedit from '../lib/external-edit';

/* Edit a stored document in the user's own application and bring it back as a new version.
   While the file is out, the document is locked for everyone else. The lock is renewed while this window is open;
   if the browser is closed it expires after 30 minutes, and a later check-in still works unless someone else has
   changed the document in the meantime (in which case the user's edited file is still safe on their own device). */
export function ExternalEdit({ open, onClose, docId, title }: { open: boolean; onClose: () => void; docId: string; title: string }) {
  const { beginExternalEdit, finishExternalEdit, abandonExternalEdit, renewEditLock } = useStore();
  const [copy, setCopy] = useState<xedit.LocalCopy | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const picked = useRef<HTMLInputElement>(null);
  const keeps = xedit.canKeepFileHandle();

  useEffect(() => {
    if (!open || !copy) return;
    const t = setInterval(() => { void renewEditLock(docId); }, 10 * 60 * 1000);
    return () => clearInterval(t);
  }, [open, copy, docId, renewEditLock]);

  const start = async () => {
    setBusy(true); setErr(''); setInfo('');
    const r = await beginExternalEdit(docId);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not start.'); return; }
    if (r.copy) setCopy(r.copy);
  };

  const submit = async (file: File) => {
    setBusy(true); setErr(''); setInfo('');
    try {
      if (copy && !(await xedit.isChanged(file, copy.sha256))) {
        setInfo('This file is identical to the copy you were given, so there is nothing new to save. Edit and save it in your application first.');
        setBusy(false); return;
      }
    } catch { /* if the comparison fails we still let the user save */ }
    const r = await finishExternalEdit(docId, file, note.trim() || 'Edited in an external application');
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'The new version could not be saved.'); return; }
    setCopy(null); setNote(''); onClose();
  };

  const fromHandle = async () => {
    if (!copy) return;
    try { await submit(await xedit.readLocalCopy(copy)); }
    catch (e) { setErr((e as Error).message || 'The file could not be read. Choose it with the button below instead.'); }
  };

  const cancel = async () => {
    if (copy) { setBusy(true); await abandonExternalEdit(docId); setBusy(false); setCopy(null); }
    setErr(''); setInfo(''); onClose();
  };

  return (
    <Modal open={open} onClose={() => { if (!busy) void cancel(); }} title="Edit in your own application" subtitle={title}
      footer={<button className="btn-ghost" disabled={busy} onClick={() => void cancel()}>{copy ? 'Cancel editing and release the lock' : 'Close'}</button>}>
      {!copy ? (
        <div className="space-y-3 text-[13px] text-ink-soft">
          <p>Work on this document in Word, WPS Office, WordCraft, a PDF editor or any other program you prefer. CORTEXA hands you a copy, locks the document so nobody else changes it meanwhile, and keeps the finished file as a new version with the earlier ones preserved.</p>
          <p>{keeps ? 'You choose where the copy is saved on your device.' : 'The copy will download to your device. This browser cannot remember where, so you will pick the file again when you finish.'} Your browser cannot start the other program for you: open the file yourself once it is saved.</p>
          {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
          <button className="btn-primary" disabled={busy} onClick={() => void start()}>{busy ? 'Preparing…' : 'Lock and save a copy to my device'}</button>
        </div>
      ) : (
        <div className="space-y-3 text-[13px] text-ink-soft">
          <p className="text-ink"><span className="font-semibold">{copy.fileName}</span> is on your device and the document is locked to you.</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Open the file in your application, make your changes and save.</li>
            <li>Come back here and bring it in.</li>
          </ol>
          <Field label="What did you change?"><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Incorporated legal comments" /></Field>
          {err && <p role="alert" className="text-[12.5px] text-clay-700">{err}</p>}
          {info && <p role="status" className="text-[12.5px] text-ink">{info}</p>}
          <div className="flex flex-wrap gap-2">
            {copy.handle && <button className="btn-primary" disabled={busy} onClick={() => void fromHandle()}>{busy ? 'Saving…' : 'I have finished: bring it back'}</button>}
            <button className={copy.handle ? 'btn-ghost' : 'btn-primary'} disabled={busy} onClick={() => picked.current?.click()}>{copy.handle ? 'Choose a different file' : 'Choose the edited file'}</button>
            <input ref={picked} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void submit(f); }} />
          </div>
          <p className="text-[11.5px] text-ink-faint">The lock is renewed while this window stays open and ends after 30 minutes otherwise. If someone else changes the document first, your edited file stays safe on your device.</p>
        </div>
      )}
    </Modal>
  );
}
