const rad = (d: number) => (d * Math.PI) / 180;

export const MIN_GROUND_KMH = 5;
export const MAX_GROUND_KMH = 140;

export interface WindResult {
  groundKmh: number;
  /** Positive = tailwind, negative = headwind. */
  tailKmh: number;
  crossKmh: number;
  /** True when the crosswind exceeded airspeed and the floor was applied. */
  stalledByCrosswind: boolean;
}

/**
 * Wind triangle. `airKmh` bird airspeed, `windKmh` wind speed, `dirFrom`
 * meteorological direction (where the wind comes FROM), `bearing` track.
 * `maxKmh` caps the ground speed (default MAX_GROUND_KMH; the drone upgrade raises it).
 */
export function windEffect(airKmh: number, windKmh: number, dirFrom: number, bearing: number, maxKmh = MAX_GROUND_KMH): WindResult {
  const windTo = rad(dirFrom + 180);
  const track = rad(bearing);
  const tail = windKmh * Math.cos(windTo - track);
  const cross = windKmh * Math.sin(windTo - track);
  const stalledByCrosswind = Math.abs(cross) >= airKmh;
  const ground = Math.sqrt(Math.max(airKmh * airKmh - cross * cross, 0)) + tail; // crab into wind
  return {
    groundKmh: Math.min(Math.max(ground, MIN_GROUND_KMH), maxKmh),
    tailKmh: tail,
    crossKmh: cross,
    stalledByCrosswind,
  };
}

export function groundSpeed(airKmh: number, windKmh: number, dirFrom: number, bearing: number): number {
  return windEffect(airKmh, windKmh, dirFrom, bearing).groundKmh;
}
