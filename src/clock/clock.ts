// The ONLY module allowed to read the wall clock (lint-enforced).
//
//   now() = anchorVirtual + (Date.now() + serverSkew - anchorReal) * mult
//   serverSkew = serverNow - Date.now()   (add it to local time to get server time)
//
// anchorReal is SERVER real ms. Changing speed re-anchors on the server (set_clock RPC),
// so virtual time never goes backwards and client skew is not multiplied by mult.

export interface ClockState {
  anchorReal: number;
  anchorVirtual: number;
  mult: number;
}

/** Row shape of public.clock (bigint columns arrive as numbers or strings). */
export interface ClockRow {
  world_id?: string;
  anchor_real: number | string;
  anchor_virtual: number | string;
  mult: number;
}

let state: ClockState = { anchorReal: Date.now(), anchorVirtual: Date.now(), mult: 1 };
let serverSkew = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

/** Real (server-corrected) wall time in ms. Use for weather lookups, never for flight times. */
export function realNow(): number {
  return Date.now() + serverSkew;
}

/** Virtual "now" in ms. Every time read in the app goes through here. */
export function now(): number {
  return state.anchorVirtual + (realNow() - state.anchorReal) * state.mult;
}

export function getClock(): ClockState {
  return state;
}

export function getSkew(): number {
  return serverSkew;
}

export function subscribeClock(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSkew(skewMs: number) {
  serverSkew = skewMs;
  emit();
}

/** Measure skew from a server timestamp, compensating for half the round trip. */
export function skewFromServerNow(serverNowMs: number, sentAt: number, receivedAt: number): number {
  return serverNowMs - (sentAt + receivedAt) / 2;
}


/**
 * Pure. How far virtual "now" moves at real time `realMs` when the clock state changes from `a` to `b`.
 * A speed change re-anchors at the current virtual time, so it gives about 0. The first sync with the
 * server, a Reset or a switch of world gives a jump.
 */
export function clockJumpMs(a: ClockState, b: ClockState, realMs: number): number {
  const at = (s: ClockState) => s.anchorVirtual + (realMs - s.anchorReal) * s.mult;
  return at(b) - at(a);
}

export function applyClockRow(row: ClockRow) {
  state = {
    anchorReal: Number(row.anchor_real),
    anchorVirtual: Number(row.anchor_virtual),
    mult: Number(row.mult),
  };
  emit();
}

/** Local-only re-anchor (offline mode, or the temporary Home time-warp slider). */
export function setLocalMult(mult: number) {
  state = { anchorReal: realNow(), anchorVirtual: now(), mult };
  emit();
}

/** Local-only reset to real time. */
export function resetLocalClock() {
  state = { anchorReal: realNow(), anchorVirtual: realNow(), mult: 1 };
  emit();
}

/** Local-only jump forward to virtual `targetMs` at 1x. Never moves time back. */
export function jumpLocalClock(targetMs: number) {
  state = { anchorReal: realNow(), anchorVirtual: Math.max(now(), targetMs), mult: 1 };
  emit();
}
