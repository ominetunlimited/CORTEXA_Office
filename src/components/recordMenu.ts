/* Right-click on any record (a row or card marked data-record). The menu is made from what the record already
   offers on screen: opening it, its own buttons and links, and copying its reference or name. So it can never
   offer something the person is not allowed to do, and a new button on a card is in its menu without more work. */
import type { MenuEntry } from './ContextMenu';

const shown = (el: HTMLElement) => el.getClientRects().length > 0;
const nameOf = (el: HTMLElement) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || '').replace(/\s+/g, ' ').trim();

export function recordEntries(target: HTMLElement, toast: (m: string) => void): MenuEntry[] | null {
  const record = target.closest<HTMLElement>('[data-record]');
  if (!record) return null;
  const { record: name = '', ref, email, phone, text } = record.dataset;
  const opener = record.matches('[data-open]') ? record : record.querySelector<HTMLElement>('[data-open]');
  const controls = Array.from(record.querySelectorAll<HTMLElement>('button, a[href]'))
    .filter((el) => el !== opener && shown(el))
    .map((el) => {
      /* "Complete <the record's name>" is said once: the heading already names the record */
      const full = nameOf(el);
      return { el, label: name && full.includes(name) ? full.replace(name, '').replace(/[\s:,]+$/, '').trim() : full };
    })
    .filter(({ label }) => label && label.length <= 60);
  const copy = (label: string, value: string | undefined): MenuEntry => !!value && {
    label, onSelect: () => void navigator.clipboard.writeText(value).then(() => toast('Copied.'), () => toast('Your browser did not allow copying.')),
  };
  return [
    name && `# ${name.length > 40 ? `${name.slice(0, 39)}…` : name}`,
    opener && { label: 'Open', onSelect: () => opener.click() },
    ...controls.map(({ el, label }) => ({
      label, disabled: (el as HTMLButtonElement).disabled, danger: /delete|remove|reject|cancel/i.test(label),
      onSelect: () => el.click(),
    })),
    '-',
    copy('Copy reference', ref),
    copy(ref ? 'Copy title' : 'Copy name', name),
    copy('Copy text', text),
    copy('Copy email', email),
    copy('Copy phone number', phone),
  ];
}
