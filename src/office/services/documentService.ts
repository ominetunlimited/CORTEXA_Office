/* Adapter: the same function names the engine expects, backed by the CORTEXA Office store.
   Permission, clearance, tenancy and audit stay with the database functions. */
import type { OfficeDocument, SessionActor, ModuleLink, DocumentKind } from '../types/office';
import { editorHost } from './host';

export async function saveDocumentContent(
  _actor: SessionActor,
  current: OfficeDocument,
  patch: { title?: string; bodyContent?: string; createVersionLabel?: string },
): Promise<OfficeDocument> {
  return editorHost().save(
    current,
    (patch.title ?? current.title).trim().slice(0, 200) || 'Untitled',
    patch.bodyContent ?? current.bodyContent,
    patch.createVersionLabel ?? 'Edited in CORTEXA Office',
  );
}

export async function createDocument(
  _actor: SessionActor,
  input: { kind: DocumentKind; title: string; bodyContent: string; moduleLink: ModuleLink; [k: string]: unknown },
): Promise<OfficeDocument> {
  return editorHost().create({ kind: input.kind, title: input.title, bodyContent: input.bodyContent, moduleLink: input.moduleLink });
}

/** The server already audits creation, versions and downloads inside its own functions. */
export async function logAuditEvent(..._args: unknown[]): Promise<void> {}
