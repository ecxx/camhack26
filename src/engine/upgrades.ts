/** Per-pigeon upgrades (TECH / HANDOFF-U1 3.5). Bought with seeds, stored on each flight at plan time. */
export type UpgradeKind = 'battery_pack' | 'gov_drone';

export const ALL_UPGRADES: readonly UpgradeKind[] = ['battery_pack', 'gov_drone'];

export interface UpgradeMods {
  /** Multiplies airspeed. */
  speed: number;
  /** Multiplies the probability of hawk events (scares and losses). */
  hawkMult: number;
  /** Multiplies the probability of Greggs events. */
  greggsMult: number;
  /** Multiplies the probability of toddler (bread) events. */
  breadMult: number;
  /** Multiplies the probability of all random events (as the personality eventMult). 0 = no events. */
  eventMult: number;
  /** Hunger does not make the pigeon slower. */
  ignoreHunger: boolean;
  /** Jet lag does not make the pigeon slower or more sleepy. */
  ignoreJetLag: boolean;
  /** The message weight does not make the pigeon slower. */
  ignorePayload: boolean;
  /** Rain has no effect: no rain slowdown, no storm stop, no soggy damage. The wind still counts. */
  weatherproof: boolean;
  /** Adds the power line event (own RNG stream 'upgrades'). */
  powerLines: boolean;
}

export const NO_UPGRADES: UpgradeMods = {
  speed: 1,
  hawkMult: 1,
  greggsMult: 1,
  breadMult: 1,
  eventMult: 1,
  ignoreHunger: false,
  ignoreJetLag: false,
  ignorePayload: false,
  weatherproof: false,
  powerLines: false,
};

export const UPGRADES: Record<UpgradeKind, Partial<UpgradeMods>> = {
  battery_pack: { powerLines: true },
  // A really strong buff: 3x speed, no random events (so no hawk loss), and nothing slows it down.
  gov_drone: {
    speed: 3,
    hawkMult: 0,
    greggsMult: 0,
    breadMult: 0,
    eventMult: 0,
    ignoreHunger: true,
    ignoreJetLag: true,
    ignorePayload: true,
    weatherproof: true,
  },
};

/** Per-bucket chance (over land) of a power line stop for a pigeon with a battery pack. */
export const POWERLINE_P = 0.04;
/** Each power line stop multiplies the airspeed by this, up to POWERLINE_MAX_BOOST. */
export const POWERLINE_BOOST = 1.1;
export const POWERLINE_MAX_BOOST = 1.3;

/** The flight has the government drone: show the drone in place of the bird. */
export function hasDrone(f: { upgrades?: readonly string[] | null } | null | undefined): boolean {
  return f?.upgrades?.includes('gov_drone') ?? false;
}

export function isUpgradeKind(s: string): s is UpgradeKind {
  return (ALL_UPGRADES as readonly string[]).includes(s);
}

/** Sorted, unique, known kinds only. */
export function normalizeUpgrades(kinds: readonly string[] | null | undefined): UpgradeKind[] {
  if (!kinds?.length) return [];
  return [...new Set(kinds.filter(isUpgradeKind))].sort();
}

/** Combine the mods of several upgrades: multipliers multiply, flags OR. */
export function combineUpgrades(kinds: readonly UpgradeKind[]): UpgradeMods {
  const out: UpgradeMods = { ...NO_UPGRADES };
  for (const k of new Set(kinds)) {
    const m = UPGRADES[k];
    if (!m) continue;
    out.speed *= m.speed ?? 1;
    out.hawkMult *= m.hawkMult ?? 1;
    out.greggsMult *= m.greggsMult ?? 1;
    out.breadMult *= m.breadMult ?? 1;
    out.eventMult *= m.eventMult ?? 1;
    out.ignoreHunger ||= m.ignoreHunger ?? false;
    out.ignoreJetLag ||= m.ignoreJetLag ?? false;
    out.ignorePayload ||= m.ignorePayload ?? false;
    out.weatherproof ||= m.weatherproof ?? false;
    out.powerLines ||= m.powerLines ?? false;
  }
  return out;
}
