/* The keys people already know from Microsoft Word. They act while the cursor is in the document.
   Ctrl+N, Ctrl+T and Ctrl+W belong to the browser and cannot be taken over. */
import { Extension, type Editor } from '@tiptap/core';
import { AllSelection, TextSelection } from '@tiptap/pm/state';

const MARK_STEP = 1;
const run = (e: Editor) => e.chain().focus();

/* The cursor ends up in the text after the break, never on the break itself (where typing would replace it). */
export function insertPageBreak(editor: Editor) {
  const top = editor.state.selection.$from.depth === 1;
  const chain = top ? run(editor).splitBlock() : run(editor);
  return chain.command(({ tr, state }) => {
    const { pageBreak, paragraph } = state.schema.nodes;
    const $at = tr.selection.$from;
    if (top && $at.depth === 1) { tr.insert($at.before(1), pageBreak.create()); return true; }
    /* inside a list or table: the break goes after the whole of it */
    const after = $at.depth ? $at.after(1) : tr.selection.to;
    tr.insert(after, [pageBreak.create(), paragraph.create()]);
    tr.setSelection(TextSelection.create(tr.doc, after + 2));
    return true;
  }).scrollIntoView().run();
}
export function stepSize(editor: Editor, step: number) {
  const now = parseFloat(editor.getAttributes('textStyle').fontSize) || 11;
  return run(editor).setFontSize(`${Math.max(6, now + step)}pt`).run();
}
/** single, one and a half, double: set on the whole paragraph, as Word does */
export function lineSpacing(editor: Editor, value: string) {
  return run(editor).command(({ tr, state }) => {
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock || !('layout' in node.attrs)) return true;
      const rest = String(node.attrs.layout ?? '').split(';').map((s) => s.trim()).filter((s) => s && !s.startsWith('line-height'));
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, layout: [...rest, `line-height: ${value}`].join('; ') });
      return false;
    });
    return true;
  }).run();
}
export function indent(editor: Editor, by: number) {
  if (editor.isActive('listItem')) return by > 0 ? run(editor).sinkListItem('listItem').run() : run(editor).liftListItem('listItem').run();
  return run(editor).command(({ tr, state }) => {
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock || !('indentLevel' in node.attrs)) return true;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLevel: Math.max(0, Math.min(10, (node.attrs.indentLevel || 0) + by)) });
      return false;
    });
    return true;
  }).run();
}
export function clearParagraph(editor: Editor) {
  return run(editor).command(({ tr, state }) => {
    const { from, to } = state.selection;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true;
      const plain = Object.fromEntries(Object.entries({ indentLevel: 0, layout: null, shadingColor: null, textAlign: 'left' }).filter(([k]) => k in node.attrs));
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...plain });
      return false;
    });
    return true;
  }).run();
}
/** Shift+F3: lower case, UPPER CASE, Each Word, keeping bold and the rest */
export function changeCase(editor: Editor) {
  const { from, to, empty } = editor.state.selection;
  if (empty) return true;
  const text = editor.state.doc.textBetween(from, to, ' ');
  const next = text === text.toLowerCase() ? 'upper' : text === text.toUpperCase() ? 'title' : 'lower';
  return run(editor).command(({ tr, state }) => {
    let atWordStart = true;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock) atWordStart = true;
      if (!node.isText) return;
      const a = Math.max(from, pos), b = Math.min(to, pos + node.nodeSize);
      const piece = node.text!.slice(a - pos, b - pos);
      let out = next === 'upper' ? piece.toUpperCase() : piece.toLowerCase();
      if (next === 'title') out = out.replace(/\S+/g, (w, i: number) => (i > 0 || atWordStart ? w[0].toUpperCase() + w.slice(1) : w));
      atWordStart = /\s$/.test(piece);
      if (out.length === piece.length) tr.replaceWith(a, b, state.schema.text(out, node.marks));
    });
    tr.setSelection(state.selection.map(tr.doc, tr.mapping));
    return true;
  }).run();
}

export interface WordKeyHandlers { link: () => void; footnote: (end: boolean) => void }

export const WordKeys = Extension.create<{ handlers: () => WordKeyHandlers }>({
  name: 'cortexaWordKeys',
  priority: 1000, // ahead of the editor's own keys, several of which mean something else in Word
  addOptions: () => ({ handlers: () => ({ link: () => {}, footnote: () => {} }) }),
  addKeyboardShortcuts() {
    const e = () => this.editor;
    const does = (fn: () => unknown) => () => { if (e().isEditable) fn(); return true; };
    const align = (a: 'left' | 'center' | 'right' | 'justify') => does(() => run(e()).setTextAlign(a).run());
    return {
      'Mod-Enter': does(() => insertPageBreak(e())),
      'Mod-l': align('left'), 'Mod-e': align('center'), 'Mod-r': align('right'), 'Mod-j': align('justify'),
      'Mod-k': does(() => this.options.handlers().link()),
      'Mod-Shift-.': does(() => stepSize(e(), MARK_STEP)), 'Mod-Shift-,': does(() => stepSize(e(), -MARK_STEP)),
      'Mod-]': does(() => stepSize(e(), MARK_STEP)), 'Mod-[': does(() => stepSize(e(), -MARK_STEP)),
      'Mod-=': does(() => run(e()).unsetSuperscript().toggleSubscript().run()),
      'Mod-Shift-=': does(() => run(e()).unsetSubscript().toggleSuperscript().run()),
      'Mod-1': does(() => lineSpacing(e(), '1')), 'Mod-2': does(() => lineSpacing(e(), '2')), 'Mod-5': does(() => lineSpacing(e(), '1.5')),
      'Mod-m': does(() => indent(e(), 1)), 'Mod-Shift-m': does(() => indent(e(), -1)),
      'Mod-q': does(() => clearParagraph(e())),
      'Mod-Space': does(() => run(e()).unsetAllMarks().run()),
      'Mod-Shift-l': does(() => {
        /* "select all" is not a place a list can be taken off, so select the text itself first */
        if (e().state.selection instanceof AllSelection) e().commands.setTextSelection({ from: 1, to: e().state.doc.content.size - 1 });
        return run(e()).toggleBulletList().run();
      }),
      'Mod-d': does(() => {}), // held back from the browser's bookmark box
      'Shift-F3': does(() => changeCase(e())),
      'Alt-Shift-d': does(() => run(e()).insertContent(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })).run()),
      'Mod-Alt-f': does(() => this.options.handlers().footnote(false)),
      'Mod-Alt-d': does(() => this.options.handlers().footnote(true)),
    };
  },
});
