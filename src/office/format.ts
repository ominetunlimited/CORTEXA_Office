/* Which editor opens which record, and the stored form of Word and Sheet documents. */
export type EditorKind = 'word' | 'sheet' | 'pdf';
export const WORD_MIME = 'application/vnd.cortexa.word+json';
export const SHEET_MIME = 'application/vnd.cortexa.sheet+json';
export const WORD_EXT = '.cortexa-word.json';
export const SHEET_EXT = '.cortexa-sheet.json';
export const EDITOR_NAME: Record<EditorKind, string> = { word: 'Word', sheet: 'Sheet', pdf: 'PDF' };
export const isNative = (mime?: string) => mime === WORD_MIME || mime === SHEET_MIME;
export function editorFor(mime?: string, fileName?: string): EditorKind | null {
  if (mime === WORD_MIME || /\.(docx|docm|odt|rtf|txt|md|html?)$/i.test(fileName ?? '')) return 'word';
  if (mime === SHEET_MIME || /\.(xlsx|xlsm|xls|ods|csv|tsv)$/i.test(fileName ?? '')) return 'sheet';
  if (/\.pdf$/i.test(fileName ?? '')) return 'pdf';
  return null;
}
