/* ==========================================================================
   CORTEXA OFFICE — NIGERIAN & MULTILINGUAL INTERFACE PREFERENCES
   Supports English plus Hausa, Yoruba, and Igbo UI terminology.
   ========================================================================== */

export type UiLocale = 'en' | 'ha' | 'yo' | 'ig';

export const LOCALE_EVENT = 'cortexa:locale-change';
const KEY = 'cortexa.ui-locale.v1';

export const UI_LOCALES: { code: UiLocale; label: string; native: string; note: string }[] = [
  { code: 'en', label: 'English', native: 'English', note: 'Default institutional wording' },
  { code: 'ha', label: 'Hausa', native: 'Hausa', note: 'Northern regional office labels' },
  { code: 'yo', label: 'Yoruba', native: 'Yorùbá', note: 'South-West regional office labels' },
  { code: 'ig', label: 'Igbo', native: 'Igbo', note: 'South-East regional office labels' },
];

export const UI_STRINGS: Record<UiLocale, {
  greeting: string;
  workspace: string;
  inTray: string;
  outTray: string;
  documents: string;
  folders: string;
  approvals: string;
  finance: string;
  save: string;
  search: string;
}> = {
  en: {
    greeting: 'Welcome back',
    workspace: 'Workspace',
    inTray: 'In-Tray',
    outTray: 'Out-Tray',
    documents: 'Documents',
    folders: 'Folders & Jackets',
    approvals: 'Approvals',
    finance: 'Finance',
    save: 'Save',
    search: 'Search register',
  },
  ha: {
    greeting: 'Barka da dawowa',
    workspace: 'Wurin Aiki',
    inTray: 'Akwatin Shiga',
    outTray: 'Akwatin Fita',
    documents: 'Takardu',
    folders: 'Fayiloli & Jaket',
    approvals: 'Amincewa',
    finance: 'Kudi',
    save: 'Ajiye',
    search: 'Bincika rajista',
  },
  yo: {
    greeting: 'Káàbọ̀ padà',
    workspace: 'Ibùdó Iṣẹ́',
    inTray: 'Àpótí Àwọlé',
    outTray: 'Àpótí Àjáde',
    documents: 'Àwọn Ìwé',
    folders: 'Fódà & Jákẹ́ẹ̀tì',
    approvals: 'Ìfọwọ́sí',
    finance: 'Ìṣúná Owó',
    save: 'Fipamọ́',
    search: 'Ṣàwárí ìforúkọsílẹ̀',
  },
  ig: {
    greeting: 'Nnọọ ọzọ',
    workspace: 'Ebe Ọrụ',
    inTray: 'Igbe Nbata',
    outTray: 'Igbe Npụta',
    documents: 'Akwụkwọ',
    folders: 'Fọlda & Jaketị',
    approvals: 'Nkwado',
    finance: 'Ego',
    save: 'Chekwaa',
    search: 'Chọọ na ndekọ',
  },
};

export function getUiLocale(): UiLocale {
  try {
    const v = localStorage.getItem(KEY) as UiLocale | null;
    if (v && v in UI_STRINGS) return v;
  } catch { /* ignore */ }
  return 'en';
}

export function setUiLocale(locale: UiLocale): void {
  try { localStorage.setItem(KEY, locale); } catch { /* ignore */ }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(LOCALE_EVENT, { detail: locale }));
}
