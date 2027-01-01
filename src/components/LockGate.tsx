import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { usePrefs } from '../lib/usePrefs';
import { LOCK_EVENT, effectiveBackground, isLockedFlag, loadDeskNotes, normalisePolicy, setLockedFlag } from '../lib/lock';
import { LockScreen } from '../views/LockScreen';

/* Wraps the workspace. Locks on request (menu or Ctrl+Alt+L) and after the person's own idle time.
   The workspace stays mounted but inert while locked, so drafts and open pages are not lost. */
export function LockGate({ children }: { children: React.ReactNode }) {
  const { me, touchSession, sector, toast } = useStore();
  const uid = me?.id;
  const { prefs } = usePrefs(uid);
  const [locked, setLocked] = useState(() => (uid ? isLockedFlag(uid) : false));
  const last = useRef(Date.now());

  const lock = useCallback(() => { if (!uid) return; setLockedFlag(uid, true); setLocked(true); }, [uid]);
  const unlock = useCallback(() => {
    if (!uid) return;
    setLockedFlag(uid, false);
    setLocked(false);
    last.current = Date.now();
    touchSession();
    const notes = loadDeskNotes(uid);
    if (notes.length > 0) {
      toast(`${notes.length} desk note${notes.length === 1 ? '' : 's'} waiting in Account → Screen lock`, 'info');
    }
  }, [uid, touchSession, toast]);

  useEffect(() => { setLocked(uid ? isLockedFlag(uid) : false); }, [uid]);

  useEffect(() => {
    const onNow = () => lock();
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 'l') { e.preventDefault(); lock(); } };
    window.addEventListener(LOCK_EVENT, onNow);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener(LOCK_EVENT, onNow); window.removeEventListener('keydown', onKey); };
  }, [lock]);

  useEffect(() => {
    if (!prefs.lockMinutes || locked) return;
    const limit = prefs.lockMinutes * 60000;
    last.current = Date.now();
    let lastMove = 0;
    const touch = () => { last.current = Date.now(); };
    const move = () => { const t = Date.now(); if (t - lastMove > 2000) { lastMove = t; touch(); } };
    const check = () => { if (Date.now() - last.current >= limit) lock(); };
    const ev: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    ev.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('visibilitychange', check);
    const iv = window.setInterval(check, 5000);
    return () => { ev.forEach((e) => window.removeEventListener(e, touch)); window.removeEventListener('pointermove', move); document.removeEventListener('visibilitychange', check); window.clearInterval(iv); };
  }, [prefs.lockMinutes, locked, lock]);

  const inertProps = locked ? ({ inert: '' } as Record<string, string>) : {};
  return (
    <>
      <div aria-hidden={locked || undefined} {...inertProps}>{children}</div>
      {locked && <LockScreen background={effectiveBackground(normalisePolicy(sector?.lock_screen), prefs.lockBackground)} onUnlock={unlock} />}
    </>
  );
}
