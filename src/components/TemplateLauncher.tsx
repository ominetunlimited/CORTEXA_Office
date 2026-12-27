/* "From template" inside a module: offers that module's templates, files the new record and opens its editor. */
import { lazy, Suspense, useState } from 'react';
import { useStore } from '../lib/store';
import type { DocCategory } from '../lib/types';
import { SHEET_EXT, SHEET_MIME, WORD_EXT, WORD_MIME } from '../office/format';

const TemplatePicker = lazy(() => import('../office/TemplatePicker'));
const OfficeEditor = lazy(() => import('../office/OfficeEditor'));

export function TemplateLauncher({ module, category = 'Memo' }: { module: string; category?: DocCategory }) {
  const { db, me, backend, canUser, addDocument } = useStore();
  const [picking, setPicking] = useState(false);
  const [docId, setDocId] = useState<string | null>(null);
  if (!canUser('create')) return null;

  const create = async (t: { kind: 'word' | 'sheet'; title: string; body: string }) => {
    setPicking(false);
    const mime = t.kind === 'sheet' ? SHEET_MIME : WORD_MIME;
    const file = new File([t.body], `${t.title}${t.kind === 'sheet' ? SHEET_EXT : WORD_EXT}`, { type: mime });
    const made = await addDocument({ title: t.title, category, security: 'Internal', fileName: file.name, file, mime, sizeKb: Math.ceil(file.size / 1024), editorContent: backend ? undefined : t.body });
    if (made) setDocId(made.id);
  };

  return <>
    <button className="btn-ghost" onClick={() => setPicking(true)}>From template</button>
    <Suspense fallback={null}>
      {picking && <TemplatePicker module={module} orgName={db.orgs.find((o) => o.id === me?.orgId)?.name ?? ''} userName={me?.name ?? ''} onClose={() => setPicking(false)} onPick={(t) => void create(t)} />}
      {docId && <OfficeEditor startEditing docId={docId} onClose={() => setDocId(null)} onOpen={setDocId} />}
    </Suspense>
  </>;
}
