import React, { useEffect, useRef, useState } from 'react';
import { OFFICIAL_COLOR_MATRIX } from '../../data/officeStandards';

interface Props {
  title: string;
  currentColor?: string;
  trigger: React.ReactNode;
  allowClear?: boolean;
  clearLabel?: string;
  quickSwatches?: { color: string; label: string }[];
  onSelect: (color: string | null) => void;
  align?: 'left' | 'right';
}

export function ColorPalettePopover({
  title,
  currentColor,
  trigger,
  allowClear = true,
  clearLabel = 'None / Reset',
  quickSwatches,
  onSelect,
  align = 'left',
}: Props) {
  const [open, setOpen] = useState(false);
  const [customHex, setCustomHex] = useState(currentColor || '#170F42');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (currentColor) setCustomHex(currentColor);
  }, [currentColor]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={title}
        aria-label={title}
        className="flex items-center gap-0.5 p-1 rounded hover:bg-slate-200/80 dark:hover:bg-slate-700"
      >
        {trigger}
      </button>

      {open && (
        <div
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 z-40 w-[236px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#170F42] shadow-xl p-2.5 space-y-2 text-[11px]`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">{title}</span>
            {allowClear && (
              <button
                type="button"
                onClick={() => {
                  onSelect(null);
                  setOpen(false);
                }}
                className="text-[#0B8CD0] hover:underline"
              >
                {clearLabel}
              </button>
            )}
          </div>

          {quickSwatches && quickSwatches.length > 0 && (
            <div className="flex items-center gap-1 pb-1.5 border-b border-slate-200 dark:border-slate-700">
              {quickSwatches.map((s) => (
                <button
                  key={s.color}
                  type="button"
                  title={s.label}
                  onClick={() => {
                    onSelect(s.color);
                    setOpen(false);
                  }}
                  style={{ backgroundColor: s.color }}
                  className={`w-5 h-5 rounded border ${
                    currentColor?.toLowerCase() === s.color.toLowerCase()
                      ? 'border-[#0B8CD0] ring-1 ring-[#0B8CD0]'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                />
              ))}
            </div>
          )}

          <div className="space-y-1">
            {OFFICIAL_COLOR_MATRIX.map((row, rIdx) => (
              <div key={rIdx} className="grid grid-cols-10 gap-1">
                {row.map((hex) => (
                  <button
                    key={`${rIdx}-${hex}`}
                    type="button"
                    title={hex}
                    onClick={() => {
                      onSelect(hex);
                      setOpen(false);
                    }}
                    style={{ backgroundColor: hex }}
                    className={`w-4 h-4 rounded-sm border transition-transform hover:scale-110 ${
                      currentColor?.toLowerCase() === hex.toLowerCase()
                        ? 'border-[#0B8CD0] ring-1 ring-[#0B8CD0]'
                        : 'border-slate-300/80 dark:border-slate-600'
                    }`}
                  />
                ))}
              </div>
            ))}
          </div>

          <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 flex items-center gap-1.5">
            <input
              type="color"
              aria-label={`Custom ${title}`}
              value={/^#[0-9a-fA-F]{6}$/.test(customHex) ? customHex : '#170F42'}
              onChange={(e) => {
                setCustomHex(e.target.value);
                onSelect(e.target.value);
              }}
              className="w-6 h-6 cursor-pointer rounded border border-slate-300 dark:border-slate-600 p-0 bg-transparent"
            />
            <input
              type="text"
              value={customHex}
              onChange={(e) => setCustomHex(e.target.value)}
              placeholder="#170F42"
              className="flex-1 min-w-0 font-mono text-[11px] px-1.5 py-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#120C34] text-[#170F42] dark:text-[#F4F1E8]"
            />
            <button
              type="button"
              onClick={() => {
                if (/^#[0-9a-fA-F]{3,6}$/.test(customHex.trim())) {
                  onSelect(customHex.trim());
                  setOpen(false);
                }
              }}
              className="px-2 py-1 rounded bg-[#170F42] text-[#F4F1E8] dark:bg-[#0B8CD0] font-medium"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
