// British English spelling files plus a definitions and synonyms index from WordNet, served from our own site.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
mkdirSync('public/lexicon', { recursive: true });
copyFileSync('node_modules/dictionary-en-gb/index.aff', 'public/lexicon/en-GB.aff');
copyFileSync('node_modules/dictionary-en-gb/index.dic', 'public/lexicon/en-GB.dic');
copyFileSync('node_modules/dictionary-en-gb/license', 'public/lexicon/en-GB.license.txt');
const shards = {};
for (const [file, pos] of [['noun', 'noun'], ['verb', 'verb'], ['adj', 'adjective'], ['adv', 'adverb']]) {
  for (const line of readFileSync(`node_modules/wordnet-db/dict/data.${file}`, 'utf8').split('\n')) {
    if (!line || line.startsWith(' ')) continue;
    const [head, gloss = ''] = line.split(' | ');
    const f = head.split(' '), count = parseInt(f[3], 16);
    const words = Array.from({ length: count }, (_, i) => f[4 + i * 2].replace(/\(.*\)$/, '').replace(/_/g, ' '));
    const meaning = gloss.split('; "')[0].trim();
    for (const w of words) {
      const key = w.toLowerCase(), letter = /^[a-z]/.test(key) ? key[0] : '_';
      const list = ((shards[letter] ??= Object.create(null))[key] ??= []);
      if (list.filter((e) => e[0] === pos).length < 3) list.push([pos, meaning, words.filter((x) => x.toLowerCase() !== key).slice(0, 8)]);
    }
  }
}
for (const [letter, data] of Object.entries(shards)) writeFileSync(`public/lexicon/wn-${letter}.json`, JSON.stringify(data));
