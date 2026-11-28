import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Mock virtual clock for the design playground.
 * It starts at a fixed moment and loops, so the flights keep moving for a demo.
 * It reads performance.now() only (the real app uses src/clock).
 */
export const T0 = Date.UTC(2026, 10, 28, 14, 0, 0); // Sat 28 Nov 2026, 14:00 London
export const LOOP_MIN = 9 * 60;
export const WARPS = [1, 60, 600, 3600] as const;

let anchorReal = performance.now();
let anchorVirtual = T0;
let mult = 60;
let paused = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function rawNow(): number {
  if (paused) return anchorVirtual;
  return anchorVirtual + (performance.now() - anchorReal) * mult;
}

/** Virtual now, looped inside [T0, T0 + LOOP_MIN). */
export function virtualNow(): number {
  const span = LOOP_MIN * 60_000;
  const d = (((rawNow() - T0) % span) + span) % span;
  return T0 + d;
}

function reanchor() {
  anchorVirtual = virtualNow();
  anchorReal = performance.now();
}

export function setMult(m: number) {
  reanchor();
  mult = m;
  emit();
}

export function setPaused(p: boolean) {
  reanchor();
  paused = p;
  emit();
}

/** Jump the clock to T0 + minutes. */
export function jumpTo(minutes: number) {
  anchorVirtual = T0 + minutes * 60_000;
  anchorReal = performance.now();
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useClockState() {
  const m = useSyncExternalStore(subscribe, () => mult);
  const p = useSyncExternalStore(subscribe, () => paused);
  return { mult: m, paused: p };
}

/** Re-renders every `everyMs` (0 = every animation frame). */
export function useNow(everyMs = 250): number {
  const [t, setT] = useState(virtualNow);
  useEffect(() => {
    const unsub = subscribe(() => setT(virtualNow()));
    if (everyMs === 0) {
      let id = requestAnimationFrame(function loop() {
        setT(virtualNow());
        id = requestAnimationFrame(loop);
      });
      return () => {
        cancelAnimationFrame(id);
        unsub();
      };
    }
    const id = setInterval(() => setT(virtualNow()), everyMs);
    return () => {
      clearInterval(id);
      unsub();
    };
  }, [everyMs]);
  return t;
}

/** Minutes since T0. */
export const minsOf = (ms: number) => (ms - T0) / 60_000;

const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/London' });

export const clockText = (ms: number) => timeFmt.format(ms);
export const dayText = (ms: number) => dayFmt.format(ms);
/** "13:00" on the day of T0, or "Fri 13:00" on another day. */
export const atMin = (min: number) => {
  const ms = T0 + min * 60_000;
  return dayText(ms) === dayText(T0) ? clockText(ms) : `${dayText(ms)} ${clockText(ms)}`;
};

export function durText(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}
