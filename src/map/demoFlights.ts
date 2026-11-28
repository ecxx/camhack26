import towns from '../../fixtures/towns.json';
import type { FlightMeta, FlightRec, PigeonRow, UserRow } from '../api/contract';
import { buildFlight, reversePath, solveCatch, type LngLat, type Personality, type Town } from '../engine';

/**
 * Local demo data for the Director page. Swap for useMyFlights() (U2) when it exists:
 * the page only needs { flights, pigeonsById, usersById }.
 */
export interface DemoWorld {
  flights: FlightRec[];
  pigeonsById: Map<string, PigeonRow>;
  usersById: Map<string, UserRow>;
}

const H = 3_600_000;
const M = 60_000;

const PLACES: Record<string, LngLat> = {
  Cambridge: [0.1218, 52.2053],
  Edinburgh: [-3.1883, 55.9533],
  Bristol: [-2.5879, 51.4545],
  London: [-0.1276, 51.5072],
  Manchester: [-2.2426, 53.4808],
  Cardiff: [-3.1791, 51.4816],
  Norwich: [1.2979, 52.6309],
};

const user = (name: string, place: string): UserRow => ({
  id: `demo-user-${name.toLowerCase()}`,
  username: name,
  home_lng: PLACES[place][0],
  home_lat: PLACES[place][1],
  home_label: place,
  tz: 'Europe/London',
  created_at: '2026-01-01T00:00:00Z',
});

const pigeon = (name: string, personality: Personality, owner: UserRow, speed: number, fedAt: number): PigeonRow => ({
  id: `demo-pigeon-${name.toLowerCase()}`,
  owner_id: owner.id,
  name,
  personality,
  base_speed_kmh: speed,
  fed_at: fedAt,
  source: 'starter',
  parent_id: null,
  skin: null,
  egg_id: null,
  lure_id: null,
  created_at: '2026-01-01T00:00:00Z',
});

/** Build a demo world around `base` (virtual ms). Departures are offsets from `base`. */
export function buildDemoWorld(base: number): DemoWorld {
  const users = [
    user('Ada', 'Cambridge'),
    user('Bram', 'Edinburgh'),
    user('Cleo', 'Bristol'),
    user('Dev', 'London'),
    user('Eli', 'Manchester'),
  ];
  const [ada, bram, cleo, dev, eli] = users;
  const pigeons = [
    pigeon('Pidge', 'showoff', ada, 80, base),
    pigeon('Sloth', 'lazy', ada, 70, base),
    pigeon('Dutiful', 'loyal', cleo, 80, base),
    pigeon('Zigzag', 'chaotic', dev, 85, base),
    pigeon('Mancy', 'loyal', eli, 80, base),
    pigeon('Hunter', 'showoff', bram, 90, base),
    pigeon('Cardiff Kid', 'lazy', cleo, 75, base),
  ];
  const pg = (n: string) => pigeons.find((p) => p.id === `demo-pigeon-${n.toLowerCase()}`)!;

  const flights: FlightRec[] = [];
  const meta = (
    from: UserRow,
    to: UserRow,
    origin: LngLat,
    dest: LngLat,
    extra: Partial<FlightMeta> = {},
  ): FlightMeta => ({
    conversationId: `demo-conv-${from.username}-${to.username}`,
    messageId: null,
    fromUser: from.id,
    toUser: to.id,
    createdBy: from.id,
    origin,
    dest,
    ...extra,
  });

  const mk = (
    id: string,
    kind: 'delivery' | 'return' | 'intercept' | 'wild',
    p: PigeonRow,
    origin: LngLat,
    dest: LngLat,
    departsAt: number,
    opts: { path?: LngLat[]; speedMult?: number; parentFlightId?: string; chars?: number } = {},
  ) =>
    buildFlight({
      id,
      kind,
      pigeon: { id: p.id, personality: p.personality, baseSpeedKmh: p.base_speed_kmh, fedAt: p.fed_at },
      origin,
      dest,
      departsAt,
      chars: opts.chars ?? 80,
      towns: towns as Town[],
      eventMult: 0.6,
      ...opts,
    });

  const push = (f: ReturnType<typeof mk>, m: FlightMeta) => flights.push({ flight: f, meta: m });

  // Target of the race: Cambridge -> Edinburgh, slow lazy bird, already airborne.
  const target = mk('demo-target', 'delivery', pg('Sloth'), PLACES.Cambridge, PLACES.Edinburgh, base - 30 * M);
  push(target, meta(ada, bram, PLACES.Cambridge, PLACES.Edinburgh));

  // Interceptor: same path, later, faster. solveCatch stores the exact catch.
  const chaserBase = mk('demo-chaser', 'intercept', pg('Hunter'), PLACES.Cambridge, PLACES.Edinburgh, base + 5 * M, {
    path: target.path,
    speedMult: 1.25,
    parentFlightId: target.id,
  });
  const hit = solveCatch(target, chaserBase);
  const chaser = { ...chaserBase, caughtAt: hit?.t ?? null, catchKm: hit?.km ?? null };
  push(chaser, meta(bram, ada, PLACES.Cambridge, PLACES.Edinburgh));

  push(
    mk('demo-bristol-london', 'delivery', pg('Dutiful'), PLACES.Bristol, PLACES.London, base - 20 * M),
    meta(cleo, dev, PLACES.Bristol, PLACES.London),
  );
  push(
    mk('demo-london-manchester', 'delivery', pg('Zigzag'), PLACES.London, PLACES.Manchester, base + 10 * M),
    meta(dev, eli, PLACES.London, PLACES.Manchester),
  );

  // Return flight on the reversed path of a delivery (carries the double tick).
  const out = mk('demo-manchester-cardiff', 'delivery', pg('Mancy'), PLACES.Manchester, PLACES.Cardiff, base - 4 * H);
  const ret = mk('demo-cardiff-manchester', 'return', pg('Mancy'), PLACES.Cardiff, PLACES.Manchester, base - 30 * M, {
    path: reversePath(out.path),
    chars: 0,
  });
  push(ret, meta(cleo, eli, PLACES.Cardiff, PLACES.Manchester));

  push(
    mk('demo-wild-norwich', 'wild', pg('Cardiff Kid'), PLACES.Norwich, PLACES.Bristol, base + 20 * M),
    meta(cleo, cleo, PLACES.Norwich, PLACES.Bristol),
  );

  return {
    flights,
    pigeonsById: new Map(pigeons.map((p) => [p.id, p])),
    usersById: new Map(users.map((u) => [u.id, u])),
  };
}
