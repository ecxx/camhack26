// Interception (owner U2 for the DB steps; planning is U1). INTERFACE.md §9.
// Nothing updates the target flight: the interceptor stores caughtAt, and effectiveEnd reads it.

import { now } from '../clock';
import type { Flight } from '../engine';
import {
  canIntercept,
  ContractError,
  flightFromRow,
  newId,
  pigeonSpecFromRow,
  planInterceptFlight,
  toVirtualMs,
  type FlightRow,
  type MessageRow,
  type PlanInterceptInput,
  type PigeonRow,
  type UnsendInput,
  type UnsendResult,
  type UserRow,
} from './contract';
import { notifyConversationsChanged } from './conversations';
import { createFlights } from './flights';
import { consumeForceCatch, readForceCatch, writeForceRecord, type ForceReason } from './forceEvent';
import { requireClient, requireUserId, toContractError, unwrap } from './internal';
import { pigeonJetLagged } from './jetlag';
import { planForcedInterceptImpl } from './plan';
import { pigeonUpgrades } from './upgrades';
import { pigeonStatuses } from './pigeons';
import { fetchSwapsFor, storeSwaps } from './swaps';

/** What the forced plan of a chaser gave: the flight (null = plan the normal way) and why. */
interface ForcedCatch {
  flight: Flight | null;
  reason: ForceReason;
  tries?: number;
  ms?: number;
}

/** A chaser that catches its target, or no flight (then the normal plan). Never rejects. */
async function planForcedCatch(input: Omit<PlanInterceptInput, 'id'>): Promise<ForcedCatch> {
  try {
    const hunt = await planForcedInterceptImpl(input, newId);
    if (!hunt) {
      console.warn('forced catch not found (the target is too far ahead); normal plan, still armed');
      return { flight: null, reason: 'not_found' };
    }
    if (!hunt.early) console.warn(`forced catch is quick (no race of 10 min or more in ${hunt.tries} tries)`);
    return { flight: hunt.flight, reason: hunt.early ? 'done' : 'late', tries: hunt.tries, ms: Math.round(hunt.ms) };
  } catch (e) {
    console.warn('forced catch failed; normal plan, still armed', e);
    return { flight: null, reason: 'error' };
  }
}

/** Exact body of the system message (INTERFACE §9). */
export const UNSEND_BODY = 'please ignore my last message';

/**
 * Unsend: check canIntercept and a home pigeon for each target, plan one intercept flight per
 * target, then insert ONE system message and the chasers with ONE createFlights call.
 * 'invalid' when a check fails, 'forbidden' when the message is not mine.
 */
export async function unsendMessage(input: UnsendInput): Promise<UnsendResult> {
  const targets = input.targets;
  if (targets.length === 0) throw new ContractError('invalid', 'pick at least one flight to chase');
  const targetIds = targets.map((t) => t.deliveryFlightId);
  const pigeonIds = targets.map((t) => t.pigeonId);
  if (new Set(targetIds).size !== targetIds.length) throw new ContractError('invalid', 'a flight is in the list twice');
  if (pigeonIds.some((p) => !p) || new Set(pigeonIds).size !== pigeonIds.length) {
    throw new ContractError('invalid', 'pick one different home pigeon for each chase');
  }

  const client = requireClient();
  const me = await requireUserId(client);

  const original = unwrap(
    await client.from('messages').select('*').eq('id', input.messageId).maybeSingle(),
    'load message',
  ) as MessageRow | null;
  if (!original || original.sender_id !== me) throw new ContractError('forbidden', 'not my message, or no such message');
  if (original.is_system) throw new ContractError('invalid', 'a system message cannot be unsent');

  const [targetRes, childRes, pigeonRes, pigeonFlightRes, meRes] = await Promise.all([
    client.from('flights').select('*').in('id', targetIds),
    client.from('flights').select('*').in('parent_flight_id', targetIds),
    client.from('pigeons').select('*').in('id', pigeonIds),
    client.from('flights').select('*').in('pigeon_id', pigeonIds),
    client.from('users').select('*').eq('id', me).maybeSingle(),
  ]);
  const targetRows = (unwrap(targetRes, 'load targets') as FlightRow[] | null) ?? [];
  const children = (unwrap(childRes, 'load intercepts') as FlightRow[] | null) ?? [];
  const pigeons = ((unwrap(pigeonRes, 'load pigeons') as PigeonRow[] | null) ?? []).filter((p) => p.owner_id === me);
  const pigeonFlights = ((unwrap(pigeonFlightRes, 'load pigeon flights') as FlightRow[] | null) ?? []).map(flightFromRow);
  const profile = unwrap(meRes, 'load profile') as UserRow | null;
  if (!profile) throw new ContractError('not_signed_in', 'finish onboarding first (no profile)');

  // A swapped flight cannot be chased: the scroll in it can be another one (TECH 8.9, INTERFACE §15).
  if ((await fetchSwapsFor(client, targetIds)).length > 0) {
    throw new ContractError('invalid', 'a scroll swap happened on this flight: too late to unsend');
  }

  // Step 1: checks.
  const nowMs = now();
  const plan = targets.map((t) => {
    const row = targetRows.find((r) => r.id === t.deliveryFlightId);
    if (!row || row.kind !== 'delivery' || row.message_id !== original.id || row.from_user !== me || !row.to_user) {
      throw new ContractError('invalid', `flight ${t.deliveryFlightId} is not a delivery of this message`);
    }
    if (children.some((c) => c.kind === 'intercept' && c.parent_flight_id === row.id)) {
      throw new ContractError('invalid', 'this flight already has an interceptor');
    }
    const target = flightFromRow(row);
    if (!canIntercept(target, nowMs)) throw new ContractError('invalid', 'too late to unsend this flight');
    const pigeon = pigeons.find((p) => p.id === t.pigeonId);
    if (!pigeon) throw new ContractError('invalid', 'a picked pigeon is not one of my pigeons');
    return { row, target, pigeon };
  });
  const away = pigeonStatuses(pigeons, pigeonFlights, nowMs).filter((s) => s.status !== 'home');
  if (away.length > 0) throw new ContractError('invalid', `pigeon ${away[0].pigeon.name} is not home (${away[0].status})`);

  // Step 2: plan the chasers BEFORE any write. If a plan fails, nothing is in the DB (no
  // "please ignore my last message" without a chaser).
  const systemMessageId = newId();
  const departsAt = toVirtualMs(now());
  // Demo only: the director armed "the next unsend always catches" for the first target (forceEvent.ts).
  const forceCatch = readForceCatch();
  let forced: ForcedCatch | null = null;
  let items;
  try {
    items = await Promise.all(
      plan.map(async ({ row, target, pigeon }, i) => {
        // Never rejects: a failed jet lag check gives false (TECH 8.10).
        const [jetLagged, upgrades] = await Promise.all([pigeonJetLagged(pigeon.id, departsAt), pigeonUpgrades(pigeon.id)]);
        const input = { target, pigeon: pigeonSpecFromRow(pigeon), departsAt, jetLagged, upgrades };
        let flight: Flight | null = null;
        if (forceCatch && i === 0) {
          forced = await planForcedCatch(input);
          flight = forced.flight;
        }
        flight ??= await planInterceptFlight({ id: newId(), ...input });
        return {
          flight: { ...flight, kind: 'intercept' as const, parentFlightId: target.id },
          extra: {
            conversationId: original.conversation_id,
            messageId: systemMessageId,
            fromUser: me,
            toUser: row.to_user,
          },
        };
      }),
    );
  } catch (e) {
    throw toContractError(e, 'plan interceptors');
  }

  // Step 3: one system message.
  const systemMessage = unwrap(
    await client
      .from('messages')
      .insert({
        id: systemMessageId,
        conversation_id: original.conversation_id,
        sender_id: me,
        body: UNSEND_BODY,
        reply_to: original.id,
        sent_at: departsAt,
        sender_tz: profile.tz,
        is_system: true,
      })
      .select('*')
      .single(),
    'insert system message',
  ) as MessageRow;
  notifyConversationsChanged();

  // Step 4: insert the chasers in one call.
  let intercepts;
  try {
    intercepts = await createFlights(items);
  } catch (e) {
    if (forceCatch) writeForceRecord({ event: 'catch', ok: false, reason: 'insert_failed' });
    const inner = toContractError(e, 'send interceptors');
    throw new ContractError(inner.code, inner.message, { cause: { systemMessageId: systemMessage.id, error: e } });
  }
  // Consumed after the insert, and only when the forced chaser is in it: otherwise it stays armed.
  if (forceCatch && forced) {
    const { reason, tries, ms } = forced as ForcedCatch;
    const ok = reason === 'done' || reason === 'late';
    if (ok) consumeForceCatch();
    writeForceRecord({ event: 'catch', ok, reason, tries, ms });
  }
  // A swap error never fails the unsend: storeSwaps logs it and returns.
  await storeSwaps(intercepts);
  return { systemMessage, intercepts };
}
