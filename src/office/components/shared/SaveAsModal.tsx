import React, { useState } from 'react';
import { Copy, Download, X } from 'lucide-react';
import { DEPARTMENTS, MODULE_LINKS, ModuleLink, OfficeDocument, Organisation, SessionActor } from '../../types/office';
import {
  DocumentEngine,
  EngineExportFormat,
  PDF_FORMAT_OPTIONS,
  SHEET_FORMAT_OPTIONS,
  WORD_FORMAT_OPTIONS,
} from '../../services/documentEngine';

interface Props {
  open: boolean;
  actor: SessionActor;
  org: Organisation;
  doc: OfficeDocument;
  liveBodyContent?: string;
  onClose: () => void;
  onCloned: (created: OfficeDocument) => void;
  onToast: (msg: string) => void;
}

export function SaveAsModal({ open, actor, org, doc, liveBodyContent, onClose, onCloned, onToast }: Props) {
  const options = doc.kind === 'word' ? WORD_FORMAT_OPTIONS : doc.kind === 'sheet' ? SHEET_FORMAT_OPTIONS : PDF_FORMAT_OPTIONS;
  const [mode, setMode] = useState<'record' | 'export'>('export');
  const [filename, setFilename] = useState(`${doc.title} Copy`);
  const [format, setFormat] = useState<EngineExportFormat>(options[0].id);
  const [department, setDepartment] = useState(doc.department);
  const [moduleLink, setModuleLink] = useState<ModuleLink>(doc.moduleLink);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const selectedMeta = options.find((o) => o.id === format) || options[0];

  const handleConfirm = async () => {
    setBusy(true);
    try {
      if (mode === 'record') {
        const created = await DocumentEngine.saveAsNewRecord(actor, org, doc, {
          title: filename.trim() || `${doc.title} (Copy)`,
          department,
          moduleLink,
          bodyContent: liveBodyContent,
        });
        onToast(`Saved as new CORTEXA record ${created.referenceNumber}.`);
        onCloned(created);
        onClose();
      } else {
        const res = await DocumentEngine.exportCopy(actor, doc, format, filename, liveBodyContent);
        onToast(
          res.warnings.length
            ? `Exported .${format} (${res.warnings[0]})`
            : `Exported "${filename}.${format}" successfully.`,
        );
        onClose();
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-white dark:bg-[#120C34] rounded-lg border border-slate-200 dark:border-slate-700 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#170F42] dark:text-[#F4F1E8]">Save As / Export Copy</h3>
            <p className="text-xs text-slate-500">Original record {doc.referenceNumber} remains untouched.</p>
          </div>
          <button onClick={onClose} aria-label="Close"><X className="w-4 h-4 text-slate-400" /></button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#170F42] text-xs font-medium">
          <button
            onClick={() => setMode('export')}
            className={`flex items-center justify-center gap-1.5 py-2 rounded ${mode === 'export' ? 'bg-white dark:bg-[#0B081F] text-[#0B8CD0]' : 'text-slate-600 dark:text-slate-300'}`}
          >
            <Download className="w-3.5 h-3.5" /> Export &amp; Download Copy
          </button>
          <button
            onClick={() => setMode('record')}
            className={`flex items-center justify-center gap-1.5 py-2 rounded ${mode === 'record' ? 'bg-white dark:bg-[#0B081F] text-[#0B8CD0]' : 'text-slate-600 dark:text-slate-300'}`}
          >
            <Copy className="w-3.5 h-3.5" /> Save As New Record
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">Filename / Title</span>
            <input
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
            />
          </label>

          {mode === 'export' ? (
            <>
              <label className="block space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Output Format</span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as EngineExportFormat)}
                  className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                >
                  {options.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-[#FAF9F5] dark:bg-[#170F42]/60 text-[11px] text-slate-600 dark:text-slate-300">
                {selectedMeta.compatibilityNote}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Department</span>
                <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]">
                  {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-600 dark:text-slate-300">Linked Module</span>
                <select value={moduleLink} onChange={(e) => setModuleLink(e.target.value as ModuleLink)} className="w-full px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]">
                  {MODULE_LINKS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button onClick={onClose} className="px-3.5 py-2 text-xs rounded border border-slate-300 dark:border-slate-700">Cancel</button>
          <button
            onClick={handleConfirm}
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold rounded bg-[#0B8CD0] text-white hover:bg-[#0977b3] disabled:opacity-40"
          >
            {busy ? 'Processing...' : mode === 'export' ? `Export .${format}` : 'Create New Record'}
          </button>
        </div>
      </div>
    </div>
  );
}
