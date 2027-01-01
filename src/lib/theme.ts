/* CORTEXA Office Appearance System — Design Direction 03
   Four calibrated working atmospheres + System preference:
     - dark  : Dark Ash (default — quiet graphite contrast, zero glare)
     - light : Clear White (crisp bright institutional mode)
     - paper : Warm Paper (tactile ivory & parchment for long reading)
     - soft  : Soft Contrast (muted sage-slate tones to reduce eye fatigue)
   Plus an independent Document Canvas mode for Word / Sheet / PDF engines:
     - white : Crisp white sheet
     - paper : Warm reading parchment
     - sage  : Soft anti-fatigue sage tint
     - dark  : Low-glare Dark Ash reading page
*/

export type ThemeMode = 'light' | 'dark' | 'paper' | 'soft';
export type ThemeChoice = ThemeMode | 'system';
export type DocCanvasMode = 'white' | 'paper' | 'sage' | 'dark';

const THEME_KEY = 'cortexa.theme';
const CANVAS_KEY = 'cortexa.doc-canvas';

export const THEME_OPTIONS: {
  value: ThemeChoice;
  label: string;
  shortLabel: string;
  description: string;
  swatch: [string, string, string];
}[] = [
  {
    value: 'dark',
    label: 'Dark Ash',
    shortLabel: 'Ash',
    description: 'Quiet contrast, reduced glare',
    swatch: ['#1d1e22', '#26282d', '#05d5e8'],
  },
  {
    value: 'light',
    label: 'Clear White',
    shortLabel: 'White',
    description: 'Bright institutional mode',
    swatch: ['#f2f0eb', '#fffefa', '#0b8cd0'],
  },
  {
    value: 'paper',
    label: 'Warm Paper',
    shortLabel: 'Paper',
    description: 'Comfortable for long reading',
    swatch: ['#e9e2d4', '#f5f0e5', '#087f91'],
  },
  {
    value: 'soft',
    label: 'Soft Contrast',
    shortLabel: 'Soft',
    description: 'Muted sage-slate and gentle',
    swatch: ['#dfe7e6', '#eff3ef', '#087f91'],
  },
  {
    value: 'system',
    label: 'Match System',
    shortLabel: 'Auto',
    description: 'Follow device light or dark mode',
    swatch: ['#f2f0eb', '#1d1e22', '#05d5e8'],
  },
];

export const DOC_CANVAS_OPTIONS: {
  value: DocCanvasMode;
  label: string;
  shortLabel: string;
  swatch: string;
  ink: string;
}[] = [
  { value: 'white', label: 'Clear white page', shortLabel: 'White', swatch: '#fffefa', ink: '#201d2a' },
  { value: 'paper', label: 'Warm paper reading', shortLabel: 'Paper', swatch: '#fbf6e9', ink: '#302a29' },
  { value: 'sage', label: 'Soft sage comfort', shortLabel: 'Sage', swatch: '#eef3ee', ink: '#263438' },
  { value: 'dark', label: 'Dark ash evening', shortLabel: 'Ash', swatch: '#222429', ink: '#ece9e2' },
];

export function isThemeMode(v: string | null): v is ThemeMode {
  return v === 'light' || v === 'dark' || v === 'paper' || v === 'soft';
}

export function getThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'ash') return 'dark';
    if (isThemeMode(v) || v === 'system') return v;
  } catch { /* storage blocked: fall back to Dark Ash */ }
  return 'dark';
}

export function resolveTheme(choice: ThemeChoice = getThemeChoice()): ThemeMode {
  if (choice !== 'system') return choice;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(choice: ThemeChoice = getThemeChoice()) {
  const mode = resolveTheme(choice);
  const el = document.documentElement;
  el.setAttribute('data-theme', mode);
  el.classList.toggle('dark', mode === 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const colors: Record<ThemeMode, string> = {
      dark: '#15112f',
      light: '#170f42',
      paper: '#e9e2d4',
      soft: '#dfe7e6',
    };
    meta.setAttribute('content', colors[mode]);
  }
  window.dispatchEvent(new CustomEvent('cortexa:theme-change', { detail: { choice, mode } }));
}

export function setThemeChoice(choice: ThemeChoice) {
  try { localStorage.setItem(THEME_KEY, choice); } catch { /* ignore */ }
  applyTheme(choice);
}

export function watchSystemTheme() {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!mq) return;
  mq.addEventListener('change', () => {
    if (getThemeChoice() === 'system') applyTheme('system');
  });
}

/* Independent Document Canvas Appearance */
export function getDocCanvas(): DocCanvasMode {
  try {
    const v = localStorage.getItem(CANVAS_KEY);
    if (v === 'white' || v === 'paper' || v === 'sage' || v === 'dark') return v;
  } catch { /* ignore */ }
  return 'paper';
}

export function applyDocCanvas(mode: DocCanvasMode = getDocCanvas()) {
  document.documentElement.setAttribute('data-doc-canvas', mode);
  window.dispatchEvent(new CustomEvent('cortexa:canvas-change', { detail: { mode } }));
}

export function setDocCanvas(mode: DocCanvasMode) {
  try { localStorage.setItem(CANVAS_KEY, mode); } catch { /* ignore */ }
  applyDocCanvas(mode);
}

export function isDarkTheme(): boolean {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark';
}
