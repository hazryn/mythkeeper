import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';
import type { CampaignState, SeatNo, ServerEvents } from '@mythkeeper/engine';

type EventName = keyof ServerEvents;
type Payload<E extends EventName> = Parameters<ServerEvents[E]>[0];

export const roomOf = (campaignId: string) => `c:${campaignId}`;
export const seatRoomOf = (campaignId: string, seat: SeatNo) => `c:${campaignId}:s:${seat}`;

/** Events that tell how a roll went (a wound, healing, a won fight) or what the scribe made of the answer (a clue in the journal): held back until the narrator has told it. */
const CONCEALED = new Set<EventName>(['hero.changed', 'combat.ended', 'journal.added', 'combat.started', 'chapter.started', 'hero.levelup', 'day.changed', 'campaign.completed', 'private.message']);
/** After the narration is written, how long the table may take to start its last line before the hold counts it as heard. */
export const REVEAL_GRACE_MS = 1500;
/** A hold never outlives this: a lost table, a failed turn or a stuck voice must not hide the wounds for good. */
export const REVEAL_LIMIT_MS = 120_000;

interface Hold {
  queued: { event: EventName; payload: unknown; seat?: SeatNo }[];
  /** The newest state held back; only the last one matters. */
  state: CampaignState | null;
  narrated: boolean;
  limit: ReturnType<typeof setTimeout>;
  grace?: ReturnType<typeof setTimeout>;
}

/** Holds the Socket.IO server set by the gateway, so services can emit without depending on the gateway. */
@Injectable()
export class Broadcaster {
  private server: Server | null = null;
  /** Connected sockets per campaign seat, to show who is at the table. */
  private readonly presence = new Map<string, Set<string>>();
  /** Per campaign: what a roll changed, waiting for the narrator to tell it. */
  private readonly holds = new Map<string, Hold>();
  /** Per campaign: whether the table's voice is playing right now (kept by the gateway). */
  private readonly speaking = new Map<string, boolean>();
  /** When each table last fell silent (ms); a table speaking now is not in it. */
  private readonly silentSince = new Map<string, number>();
  /** Per campaign: the last state the screens were sent, for a screen that joins while a hold is on. */
  private readonly shown = new Map<string, CampaignState>();

  attach(server: Server): void {
    this.server = server;
  }

  toCampaign<E extends EventName>(campaignId: string, event: E, payload: Payload<E>): void {
    const hold = this.holds.get(campaignId);
    if (hold && event === 'state') {
      hold.state = payload as CampaignState;
      return;
    }
    if (hold && CONCEALED.has(event)) {
      hold.queued.push({ event, payload });
      return;
    }
    this.emit(campaignId, event, payload);
    if (hold && event === 'narration.done') {
      hold.narrated = true;
      clearTimeout(hold.grace);
      hold.grace = setTimeout(() => this.revealIfHeard(campaignId), REVEAL_GRACE_MS).unref();
    }
  }

  toSeat<E extends EventName>(campaignId: string, seat: SeatNo, event: E, payload: Payload<E>): void {
    const hold = this.holds.get(campaignId);
    if (hold && CONCEALED.has(event)) {
      hold.queued.push({ event, payload, seat });
      return;
    }
    this.server?.to(seatRoomOf(campaignId, seat)).emit(event, payload as never);
  }

  /**
   * A roll changed health or a fight: from here until the table has spoken the narration, the screens keep the old numbers. The wound shows up when the voice has told it, not while the GM is still thinking.
   */
  conceal(campaignId: string): void {
    if (this.holds.has(campaignId)) return;
    this.holds.set(campaignId, { queued: [], state: null, narrated: false, limit: setTimeout(() => this.reveal(campaignId), REVEAL_LIMIT_MS).unref() });
  }

  /** The gateway reports the table's voice; when it falls silent after the narration, the held changes go out. */
  /** Whether the table's speakers were silent through the whole of [from, now]: a phone recording made then holds only the player's voice. A table that never reported its voice counts as silent. */
  wasSilent(campaignId: string, from: number): boolean {
    if (this.speaking.get(campaignId)) return false;
    const since = this.silentSince.get(campaignId);
    return since === undefined || since <= from;
  }

  tableSpeaking(campaignId: string, speaking: boolean): void {
    if (speaking) this.speaking.set(campaignId, true);
    else this.speaking.delete(campaignId);
    if (speaking) this.silentSince.delete(campaignId);
    else this.silentSince.set(campaignId, Date.now());
    const hold = this.holds.get(campaignId);
    if (!speaking && hold?.narrated) {
      clearTimeout(hold.grace);
      this.reveal(campaignId);
    }
  }

  /** The state a joining screen should see: during a hold, the one the others still see. */
  stateFor(campaignId: string, current: CampaignState): CampaignState {
    return this.holds.has(campaignId) ? (this.shown.get(campaignId) ?? current) : current;
  }

  markPresent(campaignId: string, seat: SeatNo, socketId: string, present: boolean): void {
    const key = `${campaignId}:${seat}`;
    const set = this.presence.get(key) ?? new Set<string>();
    if (present) set.add(socketId);
    else set.delete(socketId);
    this.presence.set(key, set);
  }

  isPresent(campaignId: string, seat: SeatNo): boolean {
    return (this.presence.get(`${campaignId}:${seat}`)?.size ?? 0) > 0;
  }

  private revealIfHeard(campaignId: string): void {
    if (!this.speaking.get(campaignId)) this.reveal(campaignId);
  }

  private reveal(campaignId: string): void {
    const hold = this.holds.get(campaignId);
    if (!hold) return;
    this.holds.delete(campaignId);
    clearTimeout(hold.limit);
    clearTimeout(hold.grace);
    for (const q of hold.queued) {
      if (q.seat) this.server?.to(seatRoomOf(campaignId, q.seat)).emit(q.event, q.payload as never);
      else this.emit(campaignId, q.event, q.payload as never);
    }
    if (hold.state) this.emit(campaignId, 'state', hold.state);
  }

  private emit<E extends EventName>(campaignId: string, event: E, payload: Payload<E>): void {
    if (event === 'state') this.shown.set(campaignId, payload as CampaignState);
    this.server?.to(roomOf(campaignId)).emit(event, payload as never);
  }
}
