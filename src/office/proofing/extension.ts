/* Red underlines for misspelt words. Right-click (long-press on Android) or F7 offers corrections. */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { isCorrect, loadSpeller } from './lexicon';

const key = new PluginKey<DecorationSet>('cortexaProof');
const WORD = /[A-Za-zÀ-ÿ]+(?:['’][A-Za-z]+)*/g;
export interface ProofTarget { word: string; x: number; y: number; replace: (text: string) => void; recheck: () => void }

async function check(view: EditorView) {
  const speller = await loadSpeller();
  if (view.isDestroyed) return;
  const marks: Decoration[] = [];
  view.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    node.forEach((child) => { text += child.isText ? child.text : ' '.repeat(child.nodeSize); });
    for (const m of text.matchAll(WORD)) {
      const around = `${text[m.index! - 1] ?? ''}${text[m.index! + m[0].length] ?? ''}`;
      if (/[\d@/_]/.test(around) || isCorrect(speller, m[0])) continue;
      marks.push(Decoration.inline(pos + 1 + m.index!, pos + 1 + m.index! + m[0].length, { class: 'cortexa-misspelt' }));
    }
    return false;
  });
  view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, marks)));
}

function open(view: EditorView, from: number, to: number) {
  const at = view.coordsAtPos(from);
  window.dispatchEvent(new CustomEvent<ProofTarget>('cortexa:proof', { detail: {
    word: view.state.doc.textBetween(from, to), x: at.left, y: at.bottom,
    replace: (text) => { view.dispatch(view.state.tr.insertText(text, from, to)); view.focus(); },
    recheck: () => void check(view),
  } }));
}

export const Proofing = Extension.create({
  name: 'cortexaProofing',
  addKeyboardShortcuts() {
    return { F7: () => {
      const view = this.editor.view, all = key.getState(view.state)?.find() ?? [];
      const next = all.find((d) => d.from >= view.state.selection.to) ?? all[0];
      if (next) { view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, next.from, next.to)).scrollIntoView()); open(view, next.from, next.to); }
      return true;
    } };
  },
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: { init: () => DecorationSet.empty, apply: (tr, set) => tr.getMeta(key) ?? set.map(tr.mapping, tr.doc) },
      props: {
        decorations: (state) => key.getState(state),
        handleDOMEvents: { contextmenu: (view, event) => {
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          const hit = at && key.getState(view.state)?.find(at.pos, at.pos)[0];
          if (!hit || !view.editable) return false;
          event.preventDefault(); open(view, hit.from, hit.to); return true;
        } },
      },
      view: (view) => {
        let timer = window.setTimeout(() => void check(view).catch(() => {}), 300);
        return {
          update: (v, before) => { if (!v.state.doc.eq(before.doc)) { clearTimeout(timer); timer = window.setTimeout(() => void check(v).catch(() => {}), 600); } },
          destroy: () => clearTimeout(timer),
        };
      },
    })];
  },
});
