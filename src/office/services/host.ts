/* The bridge between the engine and CORTEXA Office. The editor host registers it
   from the live store, so the engine never talks to a database or auth directly. */
import type { ModuleLink, OfficeDocument } from '../types/office';

export interface NewRecord {
  kind: 'word' | 'sheet' | 'pdf';
  title: string;
  bodyContent: string;
  moduleLink: ModuleLink;
}

export interface EditorHost {
  save: (current: OfficeDocument, title: string, bodyContent: string, note: string) => Promise<OfficeDocument>;
  create: (input: NewRecord) => Promise<OfficeDocument>;
}

let host: EditorHost | null = null;
export const setEditorHost = (h: EditorHost | null) => { host = h; };
export function editorHost(): EditorHost {
  if (!host) throw new Error('The editor is not connected to your workspace. Close it and open it again.');
  return host;
}
