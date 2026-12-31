import React, { useMemo } from 'react';

/* Deterministic offline-ready visual verification matrix (21×21 QR-style grid
   with authentic finder patterns). Zero external network calls, print-sharp. */
export function QrMatrix({ value, size = 112, className }: { value: string; size?: number; className?: string }) {
  const N = 21;

  const cells = useMemo(() => {
    const grid: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false));
    const fixed: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false));

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const edge = r === 0 || r === 6 || c === 0 || c === 6;
          const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = edge || core;
          fixed[r0 + r][c0 + c] = true;
        }
      }
      // Quiet separator
      for (let i = -1; i <= 7; i++) {
        for (const [rr, cc] of [
          [r0 - 1, c0 + i], [r0 + 7, c0 + i],
          [r0 + i, c0 - 1], [r0 + i, c0 + 7],
        ]) {
          if (rr >= 0 && rr < N && cc >= 0 && cc < N) {
            grid[rr][cc] = false;
            fixed[rr][cc] = true;
          }
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);

    // Timing patterns
    for (let i = 8; i < N - 8; i++) {
      grid[6][i] = i % 2 === 0;
      grid[i][6] = i % 2 === 0;
      fixed[6][i] = true;
      fixed[i][6] = true;
    }

    // Seed hash from value
    let seed = 2166136261;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    const nextBit = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) % 2 === 0;
    };

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (!fixed[r][c]) grid[r][c] = nextBit();
      }
    }
    return grid;
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${N + 2} ${N + 2}`}
      className={className}
      role="img"
      aria-label={`Verification code matrix for ${value}`}
    >
      <rect x="0" y="0" width={N + 2} height={N + 2} fill="#ffffff" rx="1.5" />
      {cells.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c + 1} y={r + 1} width="1.02" height="1.02" fill="#170f42" /> : null,
        ),
      )}
    </svg>
  );
}
