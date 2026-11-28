/**
 * Kendall tau distance: the number of pairs of messages a member received in
 * a different relative order from the order they were sent in.
 *
 * `sentRank[i]` is the send rank of the i-th message in the member's ARRIVAL
 * order. Ranks need not be contiguous. Ties are not counted as inversions.
 */
export function kendallTauDistance(sentRank: readonly number[]): number {
  let inversions = 0;
  for (let i = 0; i < sentRank.length; i++) {
    for (let j = i + 1; j < sentRank.length; j++) {
      if (sentRank[i] > sentRank[j]) inversions++;
    }
  }
  return inversions;
}

export interface Arrival {
  id: string;
  sentAt: number;
  arrivesAt: number;
}

/** Desync score for one member from their incoming messages. */
export function desyncScore(arrivals: readonly Arrival[]): number {
  const byArrival = [...arrivals].sort((a, b) => a.arrivesAt - b.arrivesAt);
  return kendallTauDistance(byArrival.map((a) => a.sentAt));
}
