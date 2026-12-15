import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config';
import type { SeatNo, VoiceSetting } from '@mythkeeper/engine';
import { Seat } from '../entities';
import { VoiceClient } from '../voice/voice.client';
import { Broadcaster } from './broadcaster.service';
import { SessionService } from './session.service';

/** A recording shorter than this (in transcribed characters, about two seconds of speech) adds too little to the reference voice. */
export const MIN_PART_CHARS = 25;
/** The first clone waits for about twelve seconds of the player's speech, joined from their recordings: a shorter reference makes a generic voice. */
const FIRST_CLONE_CHARS = 144;
/** At about twenty seconds the clone is made once more, from everything, and stays. */
const FULL_CLONE_CHARS = 240;
/** Polish speech runs at about this many transcribed characters a second; a slower speaker only makes the estimate safer. */
const CHARS_PER_SECOND = 12;

@Injectable()
export class HeroVoiceService {
  private readonly log = new Logger(HeroVoiceService.name);
  /** One seat's recordings are handled one after another, so two quick ones do not make two clones. */
  private readonly queue = new Map<string, Promise<void>>();

  constructor(
    private readonly session: SessionService,
    private readonly voice: VoiceClient,
    private readonly bus: Broadcaster,
    @InjectRepository(Seat) private readonly seats: Repository<Seat>,
  ) {}

  /** Offers a recording the table accepted (transcribed, not crosstalk) as the seat's voice sample. Works beside the story; a failure only leaves the hero with the stand-in voice. */
  offer(campaignId: string, seatNo: SeatNo, audio: { buffer: Buffer; mimetype: string }, text: string, recordedUntil: number, seconds?: number): void {
    if (text.length < MIN_PART_CHARS) return;
    // The TV reading aloud while the player spoke would end up in the clone (the hero would take the narrator's voice): only a recording made in silence counts. Its length is the recording's own (a player who holds the button and thinks records long silences); without it, an estimate from the words. Either way with a margin.
    const length = seconds !== undefined ? seconds * 1000 : (text.length / CHARS_PER_SECOND) * 1000;
    const recordedFrom = recordedUntil - Math.max(length, (text.length / CHARS_PER_SECOND) * 1000) - 2000;
    if (!this.bus.wasSilent(campaignId, recordedFrom)) {
      this.log.log(`seat ${seatNo} recording not used for the voice: the table was speaking`);
      return;
    }
    const key = `${campaignId}:${seatNo}`;
    const previous = this.queue.get(key) ?? Promise.resolve();
    const next = previous.then(() => this.collect(campaignId, seatNo, audio, text.length));
    this.queue.set(key, next);
    void this.session.track(next).finally(() => {
      if (this.queue.get(key) === next) this.queue.delete(key);
    });
  }

  /** Keeps the recording beside the seat's others and makes (or remakes, once) the clone when they add up. */
  private async collect(campaignId: string, seatNo: SeatNo, audio: { buffer: Buffer; mimetype: string }, chars: number): Promise<void> {
    try {
      const seat = await this.seats.findOne({ where: { campaignId, seatNo } });
      if (!seat) return;
      const had = seat.voiceSample;
      if (had && had.chars >= FULL_CLONE_CHARS) return;
      const dir = join(config.storageDir, 'voice-samples', campaignId, `seat-${seatNo}`);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${Date.now()}-${chars}.${extensionOf(audio.mimetype)}`), audio.buffer);
      const parts = await this.parts(dir);
      const total = parts.reduce((n, p) => n + p.chars, 0);
      const due = had ? total >= FULL_CLONE_CHARS : total >= FIRST_CLONE_CHARS;
      if (!due) return;
      const who = seat.playerName ?? `miejsce ${seatNo}`;
      const made = await this.voice.addCloneFrom(`Głos gracza: ${who}`, await Promise.all(parts.map(async (p) => ({ audio: await readFile(p.file), mime: p.mime }))));
      await this.seats.update(seat.id, { voiceSample: { cloneId: made.id, chars: total } });
      // The table may have cast another voice for this hero by hand: only our own clone is replaced.
      const speaker = `seat:${seatNo}`;
      const setting: VoiceSetting = { voice: made.id, speed: 1, pitch: 0, exaggeration: 0.5 };
      await this.seats.manager.query(
        `UPDATE campaigns SET voices = voices || jsonb_build_object($2::text, $3::jsonb) WHERE id = $1 AND (NOT voices ? $2 OR voices->$2->>'voice' = $4)`,
        [campaignId, speaker, JSON.stringify(setting), had?.cloneId ?? ''],
      );
      if (had && had.cloneId !== made.id) await this.voice.remove(had.cloneId).catch((e: Error) => this.log.warn(`old clone ${had.cloneId} not removed: ${e.message}`));
      this.log.log(`seat ${seatNo} of ${campaignId} speaks with ${made.id} (${made.seconds.toFixed(1)}s from ${parts.length} recordings)`);
      await this.session.broadcast(campaignId);
    } catch (e) {
      this.log.warn(`voice of seat ${seatNo} not cloned: ${(e as Error).message}`);
    }
  }

  /** The seat's kept recordings, oldest first, as many of the newest as make a full reference. */
  private async parts(dir: string): Promise<{ file: string; chars: number; mime: string }[]> {
    const all = (await readdir(dir))
      .map((f) => ({ f, m: /^(\d+)-(\d+)\.(\w+)$/.exec(f) }))
      .filter((x): x is { f: string; m: RegExpExecArray } => !!x.m)
      .map((x) => ({ file: join(dir, x.f), at: Number(x.m[1]), chars: Number(x.m[2]), mime: MIME[x.m[3]!] ?? 'audio/webm' }))
      .sort((a, b) => b.at - a.at);
    const kept: typeof all = [];
    let sum = 0;
    for (const p of all) {
      if (sum >= FULL_CLONE_CHARS * 1.2) break;
      kept.push(p);
      sum += p.chars;
    }
    return kept.reverse();
  }
}

const MIME: Record<string, string> = { webm: 'audio/webm', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'audio/mp4', m4a: 'audio/mp4', mp3: 'audio/mpeg' };

function extensionOf(mime: string): string {
  return Object.entries(MIME).find(([, m]) => mime.startsWith(m))?.[0] ?? 'webm';
}
