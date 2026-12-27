/* Read the text of a PDF or scan, then copy it, open it as a document, or keep a searchable copy. */
import { useEffect, useState } from 'react';
import { ocrPdf } from './ocr';

export default function OcrPanel({ bytes, canCreate, onClose, onWord, onSearchable }: { bytes: Uint8Array; canCreate: boolean; onClose: () => void; onWord: (text: string) => void; onSearchable: (bytes: Uint8Array, text: string) => void }) {
  const [state, setState] = useState<{ status: string; text?: string; out?: Uint8Array }>({ status: 'Starting…' });
  useEffect(() => {
    let live = true;
    ocrPdf(bytes, (status) => live && setState({ status }))
      .then((r) => live && setState({ status: r.text ? 'Check names, figures and dates against the page before relying on them.' : 'No text was found.', text: r.text, out: r.bytes }))
      .catch((e) => live && setState({ status: `The text could not be read: ${(e as Error).message ?? e}` }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="border-b border-line p-3 space-y-2" aria-live="polite">
      <div className="flex items-center gap-2"><p className="mr-auto text-xs">{state.status}</p><button className="btn-ghost btn-sm" onClick={onClose}>Hide</button></div>
      {state.text && <>
        <textarea className="input w-full h-32 text-xs" value={state.text} onChange={(e) => setState({ ...state, text: e.target.value })} aria-label="Recognised text" />
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost btn-sm" onClick={() => void navigator.clipboard?.writeText(state.text!)}>Copy text</button>
          {canCreate && <button className="btn-primary btn-sm" onClick={() => onWord(state.text!)}>Open as Word document</button>}
          {canCreate && state.out && <button className="btn-ghost btn-sm" onClick={() => onSearchable(state.out!, state.text!)}>Save searchable PDF copy</button>}
        </div>
      </>}
    </div>
  );
}
