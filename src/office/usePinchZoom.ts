/* Two-finger pinch (and Ctrl + wheel, which is what a laptop trackpad pinch sends) zooms the document surface only,
   never the whole application. Attach the returned ref to the element that scrolls the document. */
import { useCallback, useRef } from 'react';

export interface PinchOptions {
  /** current zoom, 1 = actual size */
  value: () => number;
  /** show this zoom now, straight on the page, without waiting for React */
  preview: (zoom: number) => void;
  /** remember it once the fingers lift */
  commit: (zoom: number) => void;
  /** the thing being zoomed, used to keep the point between the fingers where it is */
  content: (surface: HTMLElement) => Element | null;
  min?: number;
  max?: number;
}

export function usePinchZoom(options: PinchOptions) {
  const opts = useRef(options);
  opts.current = options;
  const cleanup = useRef<(() => void) | null>(null);

  return useCallback((surface: HTMLElement | null) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!surface) return;
    surface.style.touchAction = 'pan-x pan-y'; // one finger scrolls; the browser may not zoom the page from here
    let live: number | null = null, timer = 0, start: { d: number; z: number } | null = null, mid = { x: 0, y: 0 };

    const zoomTo = (z: number, x: number, y: number, px = x, py = y) => {
      const { min = 0.3, max = 3, preview, content } = opts.current;
      const next = Math.min(max, Math.max(min, z));
      const before = live ?? opts.current.value();
      const el = content(surface);
      const r = el?.getBoundingClientRect();
      preview(next);
      live = next;
      if (!el || !r) return;
      /* the spot that was under (px, py) is moved to (x, y) */
      const now = el.getBoundingClientRect();
      surface.scrollLeft += now.left + (px - r.left) * (next / before) - x;
      surface.scrollTop += now.top + (py - r.top) * (next / before) - y;
    };
    const finish = () => {
      window.clearTimeout(timer);
      start = null;
      if (live === null) return;
      const z = Math.round(live * 100) / 100;
      live = null;
      opts.current.preview(z);
      opts.current.commit(z);
    };
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const centre = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      start = { d: spread(e.touches) || 1, z: opts.current.value() };
      mid = centre(e.touches);
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length < 2) return;
      if (e.cancelable) e.preventDefault();
      const c = centre(e.touches);
      zoomTo(start.z * (spread(e.touches) / start.d), c.x, c.y, mid.x, mid.y);
      mid = c;
    };
    const onEnd = (e: TouchEvent) => { if (start && e.touches.length < 2) finish(); };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const step = Math.max(-25, Math.min(25, e.deltaY)); // a mouse notch and a trackpad both move gently
      zoomTo((live ?? opts.current.value()) * Math.exp(-step / 100), e.clientX, e.clientY);
      window.clearTimeout(timer);
      timer = window.setTimeout(finish, 160);
    };
    const onGesture = (e: Event) => e.preventDefault(); // Safari's own page zoom

    surface.addEventListener('touchstart', onStart, { passive: true });
    surface.addEventListener('touchmove', onMove, { passive: false });
    surface.addEventListener('touchend', onEnd);
    surface.addEventListener('touchcancel', onEnd);
    surface.addEventListener('wheel', onWheel, { passive: false });
    surface.addEventListener('gesturestart', onGesture);
    cleanup.current = () => {
      window.clearTimeout(timer);
      surface.removeEventListener('touchstart', onStart);
      surface.removeEventListener('touchmove', onMove);
      surface.removeEventListener('touchend', onEnd);
      surface.removeEventListener('touchcancel', onEnd);
      surface.removeEventListener('wheel', onWheel);
      surface.removeEventListener('gesturestart', onGesture);
    };
  }, []);
}
