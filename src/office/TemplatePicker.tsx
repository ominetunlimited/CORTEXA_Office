/* The institutional templates that came with the document engine. */
import { createPortal } from 'react-dom';
import { OFFICE_TEMPLATES } from './data/templates';
import type { Organisation } from './types/office';

export default function TemplatePicker({ module, orgName, userName, onPick, onClose }: { module?: string; orgName: string; userName: string; onPick: (t: { kind: 'word' | 'sheet'; title: string; body: string }) => void; onClose: () => void }) {
  const org = { id: '', name: orgName, code: '', letterheadLine1: orgName, retentionYears: 7, aiAssistEnabled: false } as unknown as Organisation;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" aria-label="Templates" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="card w-full max-w-2xl max-h-[85vh] overflow-auto p-4">
        <div className="flex items-center justify-between mb-3"><h2 className="font-bold">Start from a template</h2><button className="btn-ghost btn-sm" autoFocus onClick={onClose}>Close</button></div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {OFFICE_TEMPLATES.filter((t) => !module || t.moduleLink === module).map((t) => (
            <li key={t.id}>
              <button className="card h-full w-full p-3 text-left" onClick={() => onPick({ kind: t.kind, title: t.title, body: t.bodyFactory(org, userName) })}>
                <span className="block text-sm font-bold">{t.title}</span>
                <span className="block text-xs text-ink-soft">{t.kind === 'sheet' ? 'Spreadsheet' : 'Document'} · {t.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
