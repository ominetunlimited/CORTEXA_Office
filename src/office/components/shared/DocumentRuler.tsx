import React, { useRef, useState } from 'react';
import { MM_TO_PX } from '../../data/officeStandards';

interface HorizontalRulerProps {
  paperWidthPx: number;
  widthMm: number;
  leftMarginMm: number;
  rightMarginMm: number;
  firstLineIndentMm?: number;
  unit: 'cm' | 'in';
  zoom: number;
  readOnly?: boolean;
  onChangeMargins?: (next: { leftMm?: number; rightMm?: number; firstLineIndentMm?: number }) => void;
}

export function HorizontalRuler({
  paperWidthPx,
  widthMm,
  leftMarginMm,
  rightMarginMm,
  firstLineIndentMm = 0,
  unit,
  zoom,
  readOnly,
  onChangeMargins,
}: HorizontalRulerProps) {
  const rulerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<'left' | 'right' | 'indent' | null>(null);
  const [liveLabel, setLiveLabel] = useState<string>('');

  const scaleFactor = zoom / 100;
  const scaledWidth = paperWidthPx * scaleFactor;
  const leftPx = Math.max(0, leftMarginMm * MM_TO_PX * scaleFactor);
  const rightPx = Math.max(0, rightMarginMm * MM_TO_PX * scaleFactor);
  const indentPx = Math.max(0, firstLineIndentMm * MM_TO_PX * scaleFactor);

  const majorStepMm = unit === 'in' ? 25.4 : 10;
  const totalMajors = Math.floor(widthMm / majorStepMm);
  const ticks: { posPx: number; label?: string; kind: 'major' | 'half' | 'quarter' }[] = [];

  for (let i = 0; i <= totalMajors; i += 1) {
    const posMm = i * majorStepMm;
    ticks.push({ posPx: (posMm / widthMm) * scaledWidth, label: i > 0 ? String(i) : undefined, kind: 'major' });
    const halfMm = posMm + majorStepMm / 2;
    if (halfMm < widthMm) {
      ticks.push({ posPx: (halfMm / widthMm) * scaledWidth, kind: 'half' });
    }
    const q1 = posMm + majorStepMm / 4;
    const q3 = posMm + (majorStepMm * 3) / 4;
    if (q1 < widthMm) ticks.push({ posPx: (q1 / widthMm) * scaledWidth, kind: 'quarter' });
    if (q3 < widthMm) ticks.push({ posPx: (q3 / widthMm) * scaledWidth, kind: 'quarter' });
  }

  const startDrag = (kind: 'left' | 'right' | 'indent') => (e: React.MouseEvent) => {
    if (readOnly || !onChangeMargins) return;
    e.preventDefault();
    setDragging(kind);

    const onMove = (ev: MouseEvent) => {
      if (!rulerRef.current) return;
      const rect = rulerRef.current.getBoundingClientRect();
      const relX = Math.max(0, Math.min(rect.width, ev.clientX - rect.left));
      const mmFromLeft = (relX / rect.width) * widthMm;
      if (kind === 'left') {
        const clamped = Math.round(Math.max(8, Math.min(widthMm - rightMarginMm - 40, mmFromLeft)));
        setLiveLabel(`L: ${unit === 'in' ? (clamped / 25.4).toFixed(2) + ' in' : clamped + ' mm'}`);
        onChangeMargins({ leftMm: clamped });
      } else if (kind === 'right') {
        const mmFromRight = widthMm - mmFromLeft;
        const clamped = Math.round(Math.max(8, Math.min(widthMm - leftMarginMm - 40, mmFromRight)));
        setLiveLabel(`R: ${unit === 'in' ? (clamped / 25.4).toFixed(2) + ' in' : clamped + ' mm'}`);
        onChangeMargins({ rightMm: clamped });
      } else {
        const indent = Math.round(Math.max(0, Math.min(45, mmFromLeft - leftMarginMm)));
        setLiveLabel(`Indent: ${unit === 'in' ? (indent / 25.4).toFixed(2) + ' in' : indent + ' mm'}`);
        onChangeMargins({ firstLineIndentMm: indent });
      }
    };

    const onUp = () => {
      setDragging(null);
      setLiveLabel('');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="cortexa-ruler no-print sticky top-0 z-20 flex justify-center bg-[#EBE8DE] dark:bg-[#100B2C] border-b border-slate-300 dark:border-slate-700 py-1 px-6 select-none overflow-hidden">
      <div
        ref={rulerRef}
        style={{ width: `${scaledWidth}px` }}
        className="relative h-6 bg-white dark:bg-[#1A1344] border border-slate-300 dark:border-slate-700 shadow-xs shrink-0"
      >
        {/* Left margin band */}
        <div
          style={{ width: `${leftPx}px` }}
          className="absolute inset-y-0 left-0 bg-slate-200/80 dark:bg-slate-800/80"
        />
        {/* Right margin band */}
        <div
          style={{ width: `${rightPx}px` }}
          className="absolute inset-y-0 right-0 bg-slate-200/80 dark:bg-slate-800/80"
        />

        {/* Tick marks */}
        {ticks.map((t, idx) => (
          <div
            key={idx}
            style={{ left: `${t.posPx}px` }}
            className="absolute bottom-0 flex flex-col items-center pointer-events-none"
          >
            {t.label && (
              <span className="text-[9px] leading-none text-slate-500 dark:text-slate-400 font-mono mb-0.5 -translate-x-1/2">
                {t.label}
              </span>
            )}
            <span
              className={`w-px -translate-x-1/2 ${
                t.kind === 'major'
                  ? 'h-2.5 bg-slate-500 dark:bg-slate-400'
                  : t.kind === 'half'
                    ? 'h-1.5 bg-slate-400 dark:bg-slate-500'
                    : 'h-1 bg-slate-300 dark:bg-slate-600'
              }`}
            />
          </div>
        ))}

        {/* Draggable Left Margin Handle */}
        <div
          onMouseDown={startDrag('left')}
          title={`Left margin: ${Math.round(leftMarginMm)} mm (drag to adjust)`}
          style={{ left: `${leftPx}px` }}
          className="absolute bottom-0 -translate-x-1/2 w-2.5 h-2.5 bg-[#0B8CD0] cursor-ew-resize hover:scale-110"
        />
        {/* Draggable First-Line Indent Handle */}
        <div
          onMouseDown={startDrag('indent')}
          title={`First-line indent: ${Math.round(firstLineIndentMm)} mm (drag to adjust)`}
          style={{ left: `${leftPx + indentPx}px` }}
          className="absolute top-0 -translate-x-1/2 w-3 h-1.5 bg-[#170F42] dark:bg-[#05E1F7] rounded-b-xs cursor-ew-resize hover:scale-110"
        />
        {/* Draggable Right Margin Handle */}
        <div
          onMouseDown={startDrag('right')}
          title={`Right margin: ${Math.round(rightMarginMm)} mm (drag to adjust)`}
          style={{ right: `${rightPx}px` }}
          className="absolute bottom-0 translate-x-1/2 w-2.5 h-2.5 bg-[#0B8CD0] cursor-ew-resize hover:scale-110"
        />

        {dragging && liveLabel && (
          <div className="absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#170F42] text-[#F4F1E8] text-[10px] font-mono whitespace-nowrap shadow">
            {liveLabel}
          </div>
        )}
      </div>
    </div>
  );
}

interface VerticalRulerProps {
  paperHeightPx: number;
  heightMm: number;
  topMarginMm: number;
  bottomMarginMm: number;
  unit: 'cm' | 'in';
  zoom: number;
}

export function VerticalRuler({
  paperHeightPx,
  heightMm,
  topMarginMm,
  bottomMarginMm,
  unit,
  zoom,
  readOnly,
  onChangeMargins,
}: VerticalRulerProps & { readOnly?: boolean; onChangeMargins?: (m: { topMm?: number; bottomMm?: number }) => void }) {
  // Drag, touch or arrow keys move the top and bottom margins.
  const clamp = (mm: number) => Math.round(Math.max(0, Math.min(heightMm * 0.4, mm)));
  const handle = (side: 'top' | 'bottom', at: number) => {
    const set = (mm: number) => onChangeMargins?.(side === 'top' ? { topMm: clamp(mm) } : { bottomMm: clamp(mm) });
    const value = side === 'top' ? topMarginMm : bottomMarginMm;
    return (
      <div role="slider" tabIndex={0} aria-label={`${side === 'top' ? 'Top' : 'Bottom'} margin`} aria-valuenow={value} aria-valuemin={0} aria-valuemax={Math.round(heightMm * 0.4)}
        style={side === 'top' ? { top: `${at - 5}px` } : { bottom: `${at - 5}px` }}
        className="absolute -inset-x-1 h-2.5 rounded-sm bg-[#0B8CD0] cursor-ns-resize touch-none z-10"
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const box = e.currentTarget.parentElement!.getBoundingClientRect();
          const part = side === 'top' ? (e.clientY - box.top) / box.height : (box.bottom - e.clientY) / box.height;
          set(part * heightMm);
        }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
          if (step) { e.preventDefault(); set(value + (side === 'top' ? step : -step)); }
        }} />
    );
  };
  const scaleFactor = zoom / 100;
  const scaledHeight = paperHeightPx * scaleFactor;
  const topPx = Math.max(0, topMarginMm * MM_TO_PX * scaleFactor);
  const bottomPx = Math.max(0, bottomMarginMm * MM_TO_PX * scaleFactor);
  const majorStepMm = unit === 'in' ? 25.4 : 10;
  const totalMajors = Math.floor(heightMm / majorStepMm);

  return (
    <div
      style={{ height: `${scaledHeight}px` }}
      className="no-print hidden md:block relative w-5 shrink-0 bg-white dark:bg-[#1A1344] border border-slate-300 dark:border-slate-700 select-none mr-2"
    >
      <div style={{ height: `${topPx}px` }} className="absolute inset-x-0 top-0 bg-slate-200/80 dark:bg-slate-800/80" />
      <div style={{ height: `${bottomPx}px` }} className="absolute inset-x-0 bottom-0 bg-slate-200/80 dark:bg-slate-800/80" />
      {!readOnly && onChangeMargins && handle('top', topPx)}
      {!readOnly && onChangeMargins && handle('bottom', bottomPx)}
      {Array.from({ length: totalMajors + 1 }, (_, i) => {
        const pos = ((i * majorStepMm) / heightMm) * scaledHeight;
        return (
          <div key={i} style={{ top: `${pos}px` }} className="absolute right-0 flex items-center -translate-y-1/2">
            {i > 0 && i % 2 === 0 && (
              <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 pr-0.5 leading-none">{i}</span>
            )}
            <span className="w-1.5 h-px bg-slate-400 dark:bg-slate-500" />
          </div>
        );
      })}
    </div>
  );
}
