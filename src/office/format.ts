/* The stored form of a CORTEXA Word document: its HTML, page setup and tracked changes. */
export const WORD_MIME = 'application/vnd.cortexa.word+json';
export const WORD_EXT = '.cortexa-word.json';
export const isNativeWord = (mime?: string) => mime === WORD_MIME;
export const canOpenInWord = (mime?: string, fileName?: string) =>
  isNativeWord(mime) || /\.(docx|odt|rtf|txt|md|html?)$/i.test(fileName ?? '');
