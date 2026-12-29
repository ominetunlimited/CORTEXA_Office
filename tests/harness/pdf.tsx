/* Mounts the two PDF screens on their own, with a made-up two-page file, for tests/e2e-pdf-menus.cjs.
   Served by the Vite development server only; never part of a build. */
import { createRoot } from 'react-dom/client';
import { PDFDocument } from 'pdf-lib';
import '../../src/index.css';
import PdfStudio from '../../src/office/pdf/PdfStudio';
import { CortexaPdf } from '../../src/office/components/pdf/CortexaPdf';
import { MenuHost } from '../../src/components/ContextMenu';

const pdf = await PDFDocument.create();
pdf.addPage([595, 842]).drawText('First page'); pdf.addPage([595, 842]).drawText('Second page');
const bytes = await pdf.save();
const classic = new URLSearchParams(location.search).has('classic');
const Classic = CortexaPdf as unknown as (p: Record<string, unknown>) => React.ReactElement;

createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100vh' }}>
    {classic
      ? <Classic actor={{ uid: 'u', displayName: 'Test Officer' }} org={{ id: 'o', name: 'Test' }} onToast={() => {}} onDocUpdated={() => {}} onDocCreated={() => {}}
          doc={{ id: 'd', orgId: 'o', title: 'Test file', bodyContent: '{}', referenceNumber: 'T/1', department: 'Admin', status: 'Draft', isLocked: false, isArchived: false, versionNumber: 1 }} />
      : <PdfStudio bytes={bytes} title="Test file" onSave={async () => {}} onClose={() => {}} onEditText={() => {}} onClassic={() => {}} />}
    <MenuHost />
  </div>,
);
