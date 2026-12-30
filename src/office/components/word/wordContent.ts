/* What a CORTEXA Word document can contain. The editor and the preview use the same list, so they draw alike. */
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import { Color, FontFamily, FontSize, LineHeight, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { PageBreakNode, ParagraphFormat } from '../../lib/wordExtensions';

export const wordContent = () => [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4] },
    }),
    Underline,
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Link.configure({ openOnClick: false }),
    Image.extend({
      addAttributes() {
        return { ...this.parent?.(), width: { default: null, parseHTML: (el) => el.style.width || null, renderHTML: (a) => (a.width ? { style: `width: ${a.width}; max-width: 100%` } : {}) } };
      },
    }).configure({ inline: false, allowBase64: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    Subscript,
    Superscript,
    ParagraphFormat,
    PageBreakNode,
];
