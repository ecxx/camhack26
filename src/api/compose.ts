// Compose helpers (owner U2). TECH 8.7, task 10: the live ETA uses the wind.
// The weather is fetched ONE time for each route (when the user picks the recipient). The ETA is
// then computed on each keystroke with routeTailKmh + estimateEta, with no new fetch.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { realNow } from '../clock';
import type { LngLat, WeatherPoint } from '../engine';
import type { Live } from './contract';
import { routeSamplePoints, routeTailKmh } from './derive';
import { weatherForPath } from './plan';

const NO_WEATHER: WeatherPoint[] = [];

/**
 * Mean tailwind in km/h (negative = headwind) from `origin` to `dest`, for estimateEta({ tailKmh }).
 * data is 0 until the weather loads, and with no route. Never errors: no weather means calm.
 */
export function useRouteWind(origin: LngLat | null, dest: LngLat | null): Live<number> {
  const key = origin && dest ? `${origin[0]},${origin[1]}|${dest[0]},${dest[1]}` : '';
  const [state, setState] = useState<{ key: string; weather: WeatherPoint[] }>({ key: '', weather: NO_WEATHER });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!key || !origin || !dest) return;
    let live = true;
    // weatherForPath never throws: API -> fixture -> calm.
    void weatherForPath(routeSamplePoints(origin, dest)).then((weather) => {
      if (live) setState({ key, weather });
    });
    return () => {
      live = false;
    };
    // origin and dest are covered by key (a new array with the same coordinates does not fetch again).
  }, [key, nonce]);

  const loaded = state.key === key;
  const weather = loaded ? state.weather : NO_WEATHER;
  const data = useMemo(
    () => (origin && dest ? routeTailKmh(origin, dest, weather, realNow()) : 0),
    [key, weather],
  );
  const refetch = useCallback(async () => setNonce((n) => n + 1), []);
  return { data, loading: !!key && !loaded, error: null, refetch };
}
