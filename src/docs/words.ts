/* Amounts in words, for the languages where the wording has been written and tested.
   A language that is not here gets no "in words" line at all, rather than a wrong one. */
export type WordsLang = 'en' | 'fr' | 'es' | 'pt';
export const WORDS_LANGS: WordsLang[] = ['en', 'fr', 'es', 'pt'];
export const hasWords = (lang: string): lang is WordsLang => (WORDS_LANGS as string[]).includes(lang);
const chk = (n: number) => { if (!Number.isInteger(n) || n < 0 || n >= 1e15) throw new RangeError('Amount is outside the range that can be written in words.'); };

/* ---------- English (British) ---------- */
const EN1 = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN10 = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ENS = ['', 'thousand', 'million', 'billion', 'trillion'];
function en999(n: number): string {
  const h = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (h) parts.push(`${EN1[h]} hundred`);
  if (r) { const t = r < 20 ? EN1[r] : EN10[Math.floor(r / 10)] + (r % 10 ? `-${EN1[r % 10]}` : ''); parts.push(h ? `and ${t}` : t); }
  return parts.join(' ');
}
export function wordsEn(n: number): string {
  chk(n); if (n === 0) return 'zero';
  const g: string[] = []; let i = 0, r = n;
  while (r > 0) { const x = r % 1000; if (x) g.unshift(`${en999(x)}${ENS[i] ? ' ' + ENS[i] : ''}`); r = Math.floor(r / 1000); i++; }
  return g.map((s, k) => (k === g.length - 1 && g.length > 1 && !/hundred/.test(s) ? `and ${s}` : s)).join(', ').replace(', and ', ' and ');
}

/* ---------- French ---------- */
const FR1 = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const FR10 = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
function fr99(n: number): string {
  if (n < 20) return FR1[n];
  const t = Math.floor(n / 10), u = n % 10;
  if (t <= 6) return FR10[t] + (u === 0 ? '' : u === 1 ? '-et-un' : `-${FR1[u]}`);
  if (t === 7) return u === 1 ? 'soixante-et-onze' : `soixante-${FR1[10 + u]}`;
  if (t === 8) return u === 0 ? 'quatre-vingts' : `quatre-vingt-${FR1[u]}`;
  return `quatre-vingt-${FR1[10 + u]}`;
}
function fr999(n: number, last: boolean): string {
  const h = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (h === 1) parts.push('cent'); else if (h > 1) parts.push(`${FR1[h]} cent${r === 0 && last ? 's' : ''}`);
  if (r) parts.push(r === 80 && !last ? 'quatre-vingt' : fr99(r));
  let s = parts.join(' ');
  if (!last && r === 0 && h > 1) s = s.replace(/cents$/, 'cent');
  return s;
}
export function wordsFr(n: number): string {
  chk(n); if (n === 0) return 'zéro';
  const scale = ['', 'mille', 'million', 'milliard', 'billion'];
  const out: string[] = []; const groups: number[] = []; let r = n; while (r > 0) { groups.push(r % 1000); r = Math.floor(r / 1000); }
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]; if (!g) continue; const last = i === 0;
    if (i === 1) { out.push(g === 1 ? 'mille' : `${fr999(g, false).replace(/quatre-vingts$/, 'quatre-vingt')} mille`); continue; }
    if (i >= 2) { out.push(`${fr999(g, false)} ${scale[i]}${g > 1 ? 's' : ''}`); continue; }
    out.push(fr999(g, last));
  }
  return out.join(' ');
}

/* ---------- Spanish ---------- */
const ES1 = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const ES10 = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const ES100 = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function es99(n: number): string { if (n < 30) return ES1[n]; const t = Math.floor(n / 10), u = n % 10; return ES10[t] + (u ? ` y ${ES1[u]}` : ''); }
function es999(n: number, apocope: boolean): string {
  if (n === 100) return 'cien';
  const h = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (h) parts.push(ES100[h]); if (r) parts.push(es99(r));
  let s = parts.join(' '); if (apocope) s = s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un'); return s;
}
export function wordsEs(n: number): string {
  chk(n); if (n === 0) return 'cero';
  const groups: number[] = []; let r = n; while (r > 0) { groups.push(r % 1000); r = Math.floor(r / 1000); }
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]; if (!g) continue;
    if (i === 0) out.push(es999(g, false));
    else if (i === 1) out.push(g === 1 ? 'mil' : `${es999(g, true)} mil`);
    else if (i === 2) out.push(g === 1 ? 'un millón' : `${es999(g, true)} millones`);
    else if (i === 3) out.push(`${es999(g, true)} mil`.replace(/^un mil$/, 'mil')); // thousands of millions, written "mil millones" below
    else out.push(g === 1 ? 'un billón' : `${es999(g, true)} billones`);
  }
  if (groups.length > 3 && groups[3]) { // rebuild "mil millones" for 10^9 .. 10^11 correctly
    const mm = groups[3] * 1000 + groups[2]; const rest = [] as string[];
    rest.push(mm === 1000 ? 'mil millones' : `${es999(groups[3], true)} mil${groups[2] ? ' ' + (groups[2] === 1 ? 'un millón' : `${es999(groups[2], true)} millones`) : ' millones'}`);
    for (let i = 1; i >= 0; i--) { const g = groups[i]; if (!g) continue; rest.push(i === 1 ? (g === 1 ? 'mil' : `${es999(g, true)} mil`) : es999(g, false)); }
    return rest.join(' ');
  }
  return out.join(' ');
}

/* ---------- Portuguese (Portugal and Brazil spell these the same for amounts) ---------- */
const PT1 = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezasseis', 'dezassete', 'dezoito', 'dezanove'];
const PT10 = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const PT100 = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
function pt99(n: number): string { if (n < 20) return PT1[n]; const t = Math.floor(n / 10), u = n % 10; return PT10[t] + (u ? ` e ${PT1[u]}` : ''); }
function pt999(n: number): string {
  if (n === 100) return 'cem';
  const h = Math.floor(n / 100), r = n % 100; const parts: string[] = [];
  if (h) parts.push(PT100[h]); if (r) parts.push(pt99(r));
  return parts.join(' e ');
}
export function wordsPt(n: number): string {
  chk(n); if (n === 0) return 'zero';
  const groups: number[] = []; let r = n; while (r > 0) { groups.push(r % 1000); r = Math.floor(r / 1000); }
  const names = ['', 'mil', 'milhão|milhões', 'mil milhões|mil milhões', 'bilião|biliões']; const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]; if (!g) continue;
    if (i === 0) parts.push(pt999(g));
    else if (i === 1) parts.push(g === 1 ? 'mil' : `${pt999(g)} mil`);
    else { const [s, p] = names[i].split('|'); parts.push(`${g === 1 ? 'um' : pt999(g)} ${g === 1 ? s : p}`); }
  }
  /* "e" joins the last group when it is below 100 or a whole hundred: dois mil e quinhentos, mil e cinquenta */
  if (parts.length > 1) { const lastG = groups[0]; if (lastG && (lastG < 100 || lastG % 100 === 0)) { const last = parts.pop()!; return `${parts.join(' ')} e ${last}`; } }
  return parts.join(' ');
}

export function wordsFor(lang: WordsLang, n: number): string { return lang === 'fr' ? wordsFr(n) : lang === 'es' ? wordsEs(n) : lang === 'pt' ? wordsPt(n) : wordsEn(n); }
