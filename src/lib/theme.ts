/* Appearance: light, dark or follow-system. Stored per browser (a per-viewer
   convenience). Applied as data-theme="light"|"dark" on <html>. */
export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'cortexa.theme';

export function getThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* storage blocked: fall back to system */ }
  return 'system';
}

function resolved(choice: ThemeChoice): 'light' | 'dark' {
  if (choice !== 'system') return choice;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(choice: ThemeChoice = getThemeChoice()) {
  document.documentElement.setAttribute('data-theme', resolved(choice));
}

export function setThemeChoice(choice: ThemeChoice) {
  try { localStorage.setItem(KEY, choice); } catch { /* ignore */ }
  applyTheme(choice);
}

/* keep "system" in sync with the operating system while the app is open */
export function watchSystemTheme() {
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!mq) return;
  mq.addEventListener('change', () => { if (getThemeChoice() === 'system') applyTheme('system'); });
}
