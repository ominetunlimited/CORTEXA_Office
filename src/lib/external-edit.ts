/* Helpers for editing a CORTEXA document in the user's own desktop application (Word, WPS Office, a PDF editor
   and so on) and bringing it back as a new version.
   A web page cannot start another program or watch a file on its own. What it can do is:
   1. give the user a local copy (on browsers with the File System Access API the user picks where it is saved,
      and CORTEXA keeps a handle to that exact file so it can read it again later);
   2. read the file back when the user says they have finished, and compare it with what was handed out.
   Everywhere else the same flow works with an ordinary download and a file picker. Nothing here touches the server. */
import { sha256Hex } from './docs-service';

interface FileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(o: { mode: 'read' | 'readwrite' }): Promise<string>;
  requestPermission?(o: { mode: 'read' | 'readwrite' }): Promise<string>;
}
type SavePicker = (o: { suggestedName: string }) => Promise<FileHandleLike>;

const picker = (): SavePicker | undefined => (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

/** True on desktop Chromium browsers, where the file can be saved to a chosen place and read back from there. */
export const canKeepFileHandle = () => typeof picker() === 'function';

export interface LocalCopy { handle?: FileHandleLike; fileName: string; sha256: string }

/** Fetch the stored file from a short-lived signed link. */
export async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('The file could not be fetched.');
  return r.blob();
}

/** Put a local copy on the user's device. Returns null if the user cancelled the save dialog. */
export async function saveLocalCopy(blob: Blob, fileName: string): Promise<LocalCopy | null> {
  const sha256 = await sha256Hex(blob);
  const pick = picker();
  if (pick) {
    try {
      const handle = await pick({ suggestedName: fileName });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return { handle, fileName: handle.name, sha256 };
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return null;
      throw e;
    }
  }
  const a = document.createElement('a');
  const href = URL.createObjectURL(blob);
  a.href = href; a.download = fileName; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return { fileName, sha256 };
}

/** Read the file the user has been editing. Throws if the browser no longer lets us read it. */
export async function readLocalCopy(copy: LocalCopy): Promise<File> {
  if (!copy.handle) throw new Error('No file handle');
  const h = copy.handle;
  if (h.queryPermission && (await h.queryPermission({ mode: 'read' })) !== 'granted' && h.requestPermission) {
    if ((await h.requestPermission({ mode: 'read' })) !== 'granted') throw new Error('Permission to read the file was not given.');
  }
  return h.getFile();
}

/** Did the edited file change from the copy that was handed out? */
export async function isChanged(file: Blob, baselineSha256: string): Promise<boolean> {
  return (await sha256Hex(file)) !== baselineSha256;
}
