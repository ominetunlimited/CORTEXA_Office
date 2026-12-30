const COMMON = [['Ctrl+S', 'Save'], ['Ctrl+P', 'Print'], ['Ctrl+Z / Ctrl+Y', 'Undo, redo'], ['Ctrl+/', 'This list']];
const BY = {
  word: [['Ctrl+B, I, U', 'Bold, italic, underline'], ['Ctrl+L, E, R, J', 'Left, centre, right, justify'], ['Ctrl+F or Ctrl+H', 'Find and replace'], ['Ctrl+K', 'Insert link'], ['Ctrl+Enter', 'Page break'], ['Ctrl+1, 2, 5', 'Single, double, 1.5 line spacing'], ['Ctrl+M, Ctrl+Shift+M', 'Indent, outdent'], ['Ctrl+Q', 'Plain paragraph'], ['Ctrl+Space', 'Plain text'], ['Ctrl+=, Ctrl+Shift+=', 'Subscript, superscript'], ['Shift+F3', 'Change case'], ['Ctrl+Shift+L', 'Bulleted list'], ['Ctrl+Alt+F or D', 'Footnote, endnote'], ['Alt+Shift+D', 'Insert today\u2019s date'], ['Ctrl+Shift+> or <', 'Larger or smaller text'], ['Ctrl+Alt+1, 2, 3', 'Heading levels'], ['Ctrl+Shift+8 or 7', 'Bulleted or numbered list'], ['F7', 'Next spelling mistake'], ['Shift+F7', 'Dictionary and thesaurus'], ['F12', 'Save as']],
  sheet: [['Ctrl+C, X, V', 'Copy, cut, paste (works with Excel)'], ['Ctrl+B, I, U', 'Bold, italic, underline'], ['F2', 'Edit the cell'], ['Enter, Tab', 'Down, right'], ['Home, Ctrl+Home', 'Start of row, first cell'], ['Ctrl+Arrow', 'Jump to the edge'], ['Delete', 'Clear the cell']],
  pdf: [['Delete', 'Remove the selected mark'], ['Page Up, Page Down', 'Previous, next page'], ['Ctrl+Plus, Ctrl+Minus', 'Zoom']],
};
export default function Shortcuts({ kind, onClose }: { kind: keyof typeof BY; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={onClose}>
      <div className="card w-full max-w-md max-h-[85vh] overflow-auto p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between"><h2 className="font-bold">Keyboard shortcuts</h2><button autoFocus className="btn-ghost btn-sm" onClick={onClose}>Close</button></div>
        <table className="mt-2 w-full text-sm"><tbody>{[...BY[kind], ...COMMON].map(([k, what]) => <tr key={k} className="border-t border-line"><td className="py-1 pr-3 whitespace-nowrap"><kbd>{k}</kbd></td><td>{what}</td></tr>)}</tbody></table>
        <p className="mt-2 text-xs text-ink-soft">On a Mac, use Command for Ctrl.</p>
      </div>
    </div>
  );
}
