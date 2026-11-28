import type { Personality } from '../../engine';
import type { Skin } from '../../ui/meta';

/** One of my delivery flights of a sent message that is still in the air. */
export interface AirInfo {
  flightId: string;
  toUser: string;
  pigeonName: string;
  skin: Skin | undefined;
  personality: Personality | undefined;
  /** 0..1 */
  progress: number;
  /** Nearest town, or null over the sea. */
  town: string | null;
  /** Naive ETA text ("~1h 05m"). Never the true arrival time. */
  etaText: string;
  flying: boolean;
  /** The flight carries the government drone. */
  drone?: boolean;
}

/** A delivery that was lost. Only set once the return pigeon landed. */
export interface LostInfo {
  key: string;
  person: string;
  town: string;
  pigeon: string;
  /** The flight to follow (the limping return flight), if known. */
  followFlightId: string | null;
  /** The pigeon married on the way and retired (receipt state 'married'). There is no return flight. */
  married?: boolean;
}

/** What the chat page knows about one sent message beyond ViewerMessage. */
export interface SentExtras {
  air: AirInfo[];
  canUnsend: boolean;
  lost: LostInfo[];
}
