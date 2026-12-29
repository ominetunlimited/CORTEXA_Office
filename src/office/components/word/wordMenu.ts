/* Right-click in CORTEXA Word. Mouse and keyboard only: on a touch screen the device's own cut, copy and paste
   bubble is left alone, because replacing it would take away the handles people select text with. */
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { Editor } from '@tiptap/react';
import { openMenu, type MenuEntry } from '../../../components/ContextMenu';

interface Extra { readOnly: boolean; onToast: (m: string) => void; onFootnote: () => void }

async function paste(editor: Editor, plain: boolean, onToast: (m: string) => void) {
  try {
    let html = '';
    if (!plain && navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) if (item.types.includes('text/html')) html = await (await item.getType('text/html')).text();
    }
    const text = html ? '' : await navigator.clipboard.readText();
    editor.view.focus();
    if (html) editor.view.pasteHTML(html);
    else if (text) editor.view.pasteText(text);
    else onToast('There is nothing to paste.');
  } catch {
    onToast(`Your browser did not allow pasting from the menu. Press Ctrl+${plain ? 'Shift+' : ''}V instead.`);
  }
}

function askLink(editor: Editor) {
  const url = window.prompt('Link address (https://...)', editor.getAttributes('link').href ?? '');
  if (url && /^(https?:|mailto:)/i.test(url)) editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
}

export function wordEntries(editor: Editor, { readOnly, onToast, onFootnote }: Extra): MenuEntry[] {
  const empty = editor.state.selection.empty;
  const run = () => editor.chain().focus();
  const clipboard = (what: 'cut' | 'copy') => () => { editor.view.focus(); if (!document.execCommand(what)) onToast(`Press Ctrl+${what === 'cut' ? 'X' : 'C'} instead.`); };
  const picture = editor.isActive('image'), table = editor.isActive('table'), link = editor.isActive('link');
  const clip: MenuEntry[] = [
    !readOnly && { label: 'Cut', hint: 'Ctrl+X', disabled: empty, onSelect: clipboard('cut') },
    { label: 'Copy', hint: 'Ctrl+C', disabled: empty, onSelect: clipboard('copy') },
    !readOnly && { label: 'Paste', hint: 'Ctrl+V', onSelect: () => void paste(editor, false, onToast) },
    !readOnly && { label: 'Paste as plain text', hint: 'Ctrl+Shift+V', onSelect: () => void paste(editor, true, onToast) },
    { label: 'Select all', hint: 'Ctrl+A', onSelect: () => run().selectAll().run() },
  ];
  if (readOnly) return clip;
  const toggle = (label: string, name: string, on: () => void, hint?: string): MenuEntry => ({ label, hint, checked: editor.isActive(name), onSelect: on });
  const align = (label: string, value: 'left' | 'center' | 'right' | 'justify'): MenuEntry => ({ label, checked: editor.isActive({ textAlign: value }), onSelect: () => run().setTextAlign(value).run() });
  return [
    ...clip, '-',
    /* in a table, the table comes first: it is why someone right-clicked there */
    ...(table ? [
      '# Table',
      { label: 'Insert row above', onSelect: () => run().addRowBefore().run() },
      { label: 'Insert row below', onSelect: () => run().addRowAfter().run() },
      { label: 'Insert column left', onSelect: () => run().addColumnBefore().run() },
      { label: 'Insert column right', onSelect: () => run().addColumnAfter().run() },
      editor.can().mergeCells() && { label: 'Merge cells', onSelect: () => run().mergeCells().run() },
      editor.can().splitCell() && { label: 'Split cell', onSelect: () => run().splitCell().run() },
      { label: 'Delete row', danger: true, onSelect: () => run().deleteRow().run() },
      { label: 'Delete column', danger: true, onSelect: () => run().deleteColumn().run() },
      { label: 'Delete table', danger: true, onSelect: () => run().deleteTable().run() },
    ] : []), '-',
    ...(picture ? [
      '# Picture',
      ...['25%', '50%', '75%', '100%'].map((width) => ({ label: `Width ${width}`, checked: editor.getAttributes('image').width === width, onSelect: () => run().updateAttributes('image', { width }).run() })),
      { label: 'Remove picture', danger: true, onSelect: () => run().deleteSelection().run() },
    ] : [
      toggle('Bold', 'bold', () => run().toggleBold().run(), 'Ctrl+B'),
      toggle('Italic', 'italic', () => run().toggleItalic().run(), 'Ctrl+I'),
      toggle('Underline', 'underline', () => run().toggleUnderline().run(), 'Ctrl+U'),
      !empty && { label: 'Clear formatting', onSelect: () => run().unsetAllMarks().clearNodes().run() },
      '-',
      toggle('Bulleted list', 'bulletList', () => run().toggleBulletList().run()),
      toggle('Numbered list', 'orderedList', () => run().toggleOrderedList().run()),
      align('Align left', 'left'), align('Centre', 'center'), align('Align right', 'right'), align('Justify', 'justify'),
      '-',
      (!empty || link) && { label: link ? 'Edit link' : 'Add link', hint: 'Ctrl+K', onSelect: () => askLink(editor) },
      link && { label: 'Remove link', onSelect: () => run().extendMarkRange('link').unsetLink().run() },
      { label: 'Insert footnote', onSelect: onFootnote },
      { label: 'Insert page break', hint: 'Ctrl+Enter', onSelect: () => run().insertContent('<div data-page-break="true"></div><p></p>').run() },
    ]),
  ];
}

export function wordMenu(editor: Editor | null, extra: Extra) {
  let touch = false;
  const open = (x: number, y: number) => openMenu(x, y, wordEntries(editor!, extra), 'Text actions');
  return {
    onPointerDownCapture: (e: PointerEvent) => { touch = e.pointerType === 'touch'; (e.currentTarget as HTMLElement).dataset.touch = touch ? '1' : ''; },
    onContextMenu: (e: MouseEvent<HTMLElement>) => {
      /* defaultPrevented: the spelling menu already answered for a misspelt word */
      if (!editor || e.defaultPrevented || e.currentTarget.dataset.touch === '1') return;
      const view = editor.view;
      const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at) {
        const picture = view.state.doc.nodeAt(at.inside)?.type.name === 'image' ? at.inside : null;
        const inside = view.state.selection.ranges.some((r) => !view.state.selection.empty && at.pos >= r.$from.pos && at.pos <= r.$to.pos);
        if (picture !== null) editor.commands.setNodeSelection(picture);
        else if (!inside) editor.commands.setTextSelection(at.pos);
      }
      view.focus();
      if (open(e.clientX, e.clientY)) e.preventDefault();
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      e.currentTarget.dataset.touch = '';
      if (!editor || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return;
      e.preventDefault(); e.stopPropagation();
      const c = editor.view.coordsAtPos(editor.state.selection.head);
      open(c.left, c.bottom + 2);
    },
  };
}
