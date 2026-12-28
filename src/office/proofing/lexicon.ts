/* Spelling, meanings and synonyms, all on the device. */
import NSpell from 'nspell';

const url = (f: string) => `${import.meta.env.BASE_URL}lexicon/${f}`;
const OWN = 'cortexa.dictionary';
export const ownWords = (): string[] => { try { return JSON.parse(localStorage.getItem(OWN) ?? '[]'); } catch { return []; } };
let speller: Promise<ReturnType<typeof NSpell>> | null = null;
const seen = new Map<string, boolean>();

export function loadSpeller() {
  speller ??= Promise.all(['en-GB.aff', 'en-GB.dic'].map(async (f) => { const r = await fetch(url(f)); if (!r.ok) throw new Error('Dictionary unavailable'); return r.text(); }))
    .then(([aff, dic]) => { const s = NSpell(aff, dic); ownWords().forEach((w) => s.add(w)); return s; })
    .catch((e) => { speller = null; throw e; });
  return speller;
}
export function isCorrect(s: ReturnType<typeof NSpell>, word: string) {
  // Acronyms and reference codes are left alone, as office programs do.
  if (word.length < 2 || word === word.toUpperCase()) return true;
  let ok = seen.get(word);
  if (ok === undefined) { ok = s.correct(word.replace(/’/g, "'")); seen.set(word, ok); }
  return ok;
}
export async function learn(word: string) {
  try { localStorage.setItem(OWN, JSON.stringify([...new Set([...ownWords(), word])])); } catch { /* private mode */ }
  (await loadSpeller()).add(word); seen.clear();
}

export type Sense = [pos: string, meaning: string, synonyms: string[]];
const shards = new Map<string, Promise<Record<string, Sense[]>>>();
export async function lookup(word: string): Promise<{ word: string; senses: Sense[] }> {
  const w = word.trim().toLowerCase();
  // Try the word as typed, then its likely root (meetings, approved, planning).
  const forms = [w, w.replace(/ies$/, 'y'), w.replace(/es$/, ''), w.replace(/s$/, ''), w.replace(/ed$/, ''), w.replace(/d$/, ''), w.replace(/ing$/, ''), w.replace(/ing$/, 'e'), w.replace(/(.)\1(ed|ing)$/, '$1')];
  const letter = /^[a-z]/.test(w) ? w[0] : '_';
  let shard = shards.get(letter);
  if (!shard) { shard = fetch(url(`wn-${letter}.json`)).then((r) => (r.ok ? r.json() : {})); shards.set(letter, shard); }
  const data = await shard;
  const found = forms.find((f) => Object.prototype.hasOwnProperty.call(data, f));
  return { word: found ?? w, senses: found ? data[found] : [] };
}
