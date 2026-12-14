import { Injectable } from '@nestjs/common';
import { nearDuplicate, type SeatNo } from '@mythkeeper/engine';

/** How long a hands-free utterance waits, counted from its arrival, for a copy from the other phone. */
export const CROSSTALK_WINDOW_MS = 1500;
/** Two copies of one sentence end at the same moment on both phones, so they arrive close together; a reply said seconds later is a new sentence, even with the same words. */
export const CROSSTALK_PAIR_MS = 1500;
/** Longest wait for the other copy's transcription before deciding without it. */
const MAX_WAIT_MS = 4000;

export interface Utterance {
  campaignId: string;
  seatNo: SeatNo;
  /** Loudness on the phone that sent it (dBFS); a pressed button or typed text counts as deliberate and always wins. */
  level: number;
  handsFree: boolean;
  at: number;
  text: string | null;
  lost: boolean;
  settled: boolean;
  /** Resolves when the text is known (or the request failed). */
  heard: Promise<void>;
  hear: () => void;
}

/**
 * Two phones on one table both hear whoever speaks. In hands-free mode a phone sends what it heard, so one sentence can arrive twice: from the speaker's phone and, quieter, from the other one; or once by button and once from the other phone's open microphone. Every utterance is registered on arrival, before transcription, and a hands-free one is held briefly; of two near-identical utterances that arrived together, the deliberate one (button, text) or else the louder one is kept.
 */
@Injectable()
export class CrosstalkService {
  private readonly recent = new Map<string, Utterance[]>();
  /** Overridable in tests. */
  now: () => number = () => Date.now();
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Registers an utterance the moment its request arrives. */
  open(campaignId: string, seatNo: SeatNo, opts: { handsFree: boolean; level?: number }): Utterance {
    const at = this.now();
    const list = (this.recent.get(campaignId) ?? []).filter((u) => at - u.at < CROSSTALK_PAIR_MS + MAX_WAIT_MS * 2);
    let hear!: () => void;
    const heard = new Promise<void>((r) => (hear = r));
    const u: Utterance = { campaignId, seatNo, level: opts.handsFree ? (opts.level ?? -30) : 0, handsFree: opts.handsFree, at, text: null, lost: false, settled: false, heard, hear };
    list.push(u);
    this.recent.set(campaignId, list);
    return u;
  }

  /** The request ended without words (silence, an error): nothing to compare. */
  drop(u: Utterance): void {
    u.lost = true;
    u.settled = true;
    u.hear();
    this.forget(u);
  }

  /** Resolves true when this utterance should be played, false when the same words came deliberately or louder from the other seat. Deliberate utterances never wait. */
  async settle(u: Utterance, text: string): Promise<boolean> {
    u.text = text;
    u.hear();
    if (u.handsFree) {
      await this.sleep(Math.max(0, u.at + CROSSTALK_WINDOW_MS - this.now()));
      // A copy that arrived together with this one but is still being transcribed: wait for its words, within reason.
      const pending = this.partners(u).filter((o) => o.text === null);
      if (pending.length) await Promise.race([Promise.all(pending.map((o) => o.heard)), this.sleep(MAX_WAIT_MS)]);
    }
    for (const o of this.partners(u)) if (o.text !== null && nearDuplicate(text, [o.text]) && this.beats(o, u)) u.lost = true;
    u.settled = true;
    this.forget(u);
    return !u.lost;
  }

  private partners(u: Utterance): Utterance[] {
    return (this.recent.get(u.campaignId) ?? []).filter((o) => o !== u && o.seatNo !== u.seatNo && Math.abs(o.at - u.at) <= CROSSTALK_PAIR_MS);
  }

  /** Whether `a` wins over `b` for the same words. */
  private beats(a: Utterance, b: Utterance): boolean {
    if (a.lost && a.settled) return false;
    // A pressed button is never dropped, and it beats any open-microphone copy of the same words.
    if (!b.handsFree) return false;
    if (!a.handsFree) return true;
    if (a.level !== b.level) return a.level > b.level;
    // Equally loud: the one already played stays, otherwise the earlier one.
    return a.settled || a.at < b.at;
  }

  private forget(u: Utterance): void {
    const list = this.recent.get(u.campaignId);
    if (!list) return;
    const cutoff = this.now() - CROSSTALK_PAIR_MS - MAX_WAIT_MS * 2;
    const kept = list.filter((o) => o.at >= cutoff);
    if (kept.length) this.recent.set(u.campaignId, kept);
    else this.recent.delete(u.campaignId);
  }
}
