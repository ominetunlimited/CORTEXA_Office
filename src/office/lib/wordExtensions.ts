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
              return ml > 0 && ml % 28 === 0 ? ml / 28 : 0; // other indents are kept exactly by 'layout'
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
        types: ['paragraph', 'heading'],
        attributes: {
          layout: {
            default: null,
            parseHTML: (element) => {
              const keep = ['margin-top', 'margin-bottom', 'margin-right', 'line-height', 'font-size', 'font-family', 'text-indent', 'border-bottom'];
              const ml = parseFloat(element.style.marginLeft || '0');
              if (ml && !(ml > 0 && ml % 28 === 0)) keep.push('margin-left');
              return keep.map((k) => (element.style.getPropertyValue(k) ? `${k}: ${element.style.getPropertyValue(k)}` : '')).filter(Boolean).join('; ') || null;
            },
            renderHTML: (attributes) => (attributes.layout ? { style: attributes.layout } : {}),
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
