export const MAX_CHARS = 280;
const FREE_CHARS = 40;
const MIN_MULT = 0.65;

/** 1.0 up to 40 chars, linearly down to 0.65 at 280. */
export function payloadMult(chars: number): number {
  const t = Math.min(Math.max((chars - FREE_CHARS) / (MAX_CHARS - FREE_CHARS), 0), 1);
  return 1 - (1 - MIN_MULT) * t;
}
