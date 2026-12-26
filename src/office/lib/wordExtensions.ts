import { Extension, Node } from '@tiptap/core';

/**
 * Paragraph & Heading Shading (Background Color) + Indent + First-line Indent
 * extension matching Google Docs / Word paragraph formatting semantics.
 */
export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          shadingColor: {
            default: null,
            parseHTML: (element) => element.style.backgroundColor || null,
            renderHTML: (attributes) => {
              if (!attributes.shadingColor) return {};
              return { style: `background-color: ${attributes.shadingColor}` };
            },
          },
          indentLevel: {
            default: 0,
            parseHTML: (element) => {
              const ml = parseFloat(element.style.marginLeft || '0');
              return Number.isFinite(ml) && ml > 0 ? Math.round(ml / 28) : 0;
            },
            renderHTML: (attributes) => {
              const lvl = Number(attributes.indentLevel || 0);
              if (lvl <= 0) return {};
              return { style: `margin-left: ${lvl * 28}px` };
            },
          },
        },
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          backgroundColor: {
            default: null,
            parseHTML: (element) => element.style.backgroundColor || null,
            renderHTML: (attributes) => {
              if (!attributes.backgroundColor) return {};
              return { style: `background-color: ${attributes.backgroundColor}` };
            },
          },
        },
      },
    ];
  },
});

/** Visual and print-ready Page Break node */
export const PageBreakNode = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  parseHTML() {
    return [{ tag: 'div[data-page-break="true"]' }];
  },
  renderHTML() {
    return ['div', { 'data-page-break': 'true', class: 'cortexa-page-break', contenteditable: 'false' }];
  },
});
