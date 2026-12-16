import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Not, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { chronicleSchema, finaleSchema, mendWords, type Chronicle, type FinaleView } from '@mythkeeper/engine';
import { Campaign, GameEvent, JournalEntry, TranscriptEntry } from '../entities';
import { OllamaService } from '../llm/ollama.service';
import { chronicleMessages, finaleMessages, gmMessages, recapTask } from '../llm/prompts';
import { foldMemory } from './memory';
import { Broadcaster } from './broadcaster.service';
import { NarratorService } from './narrator.service';
import { Loaded, SessionService, inStory } from './session.service';

/** Most lines of one session the chronicler reads; older ones are already in the running summary. */
const SESSION_LINES = 80;
/** Facts one campaign leaves in the world: enough to matter, few enough to stay in the GM's prompt. */
const LEGACY_FACTS = 5;

/**
 * The campaign's memory between evenings: "Previously in..." when the players come back, and a chronicle entry with a hook when they stop for the night.
 */
@Injectable()
export class ChronicleService {
  private readonly log = new Logger(ChronicleService.name);

  constructor(
    private readonly llm: OllamaService,
    private readonly narrator: NarratorService,
    private readonly session: SessionService,
    private readonly bus: Broadcaster,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(GameEvent) private readonly events: Repository<GameEvent>,
    @InjectRepository(JournalEntry) private readonly journal: Repository<JournalEntry>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
  ) {}

  async recap(l: Loaded): Promise<void> {
    const turnId = randomUUID();
    this.bus.toCampaign(l.campaign.id, 'gm.thinking', { turnId, thinking: true, label: 'Mistrz Gry przegląda kronikę' });
    try {
      const ctx = await this.session.context(l);
      await this.narrator.narrate(l, turnId, gmMessages(ctx, recapTask(l.bundle.world.world.previously, l.seats.filter(inStory).map((s) => s.character!.name))), { channel: 'recap' });
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'recap', payload: {} }));
    } finally {
      this.bus.toCampaign(l.campaign.id, 'gm.thinking', { turnId, thinking: false });
      this.bus.toCampaign(l.campaign.id, 'narration.done', { turnId });
    }
  }

  /**
   * The story is over: the chronicler writes the epilogue, each hero's fate and what the world will remember, and the narrator reads it to the table. Told once; the heroes may then go on in another campaign of the same world.
   */
  async finale(l: Loaded): Promise<FinaleView | null> {
    const id = l.campaign.id;
    if (l.campaign.completedAt) return null;
    const turnId = randomUUID();
    this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: true, label: 'Kronikarz pisze epilog' });
    try {
      const heroes = l.seats.filter(inStory).map((s) => s.character!.name);
      const [rows, journal] = await Promise.all([
        this.transcript.find({ where: { campaignId: id, channel: 'play' }, order: { id: 'DESC' }, take: SESSION_LINES }),
        this.journal.find({ where: { campaignId: id, kind: Not('chapter') }, order: { id: 'ASC' } }),
      ]);
      const raw = await this.llm.json(
        finaleSchema,
        finaleMessages(l.bundle.world.world.name, l.bundle.campaign.pack.title, heroes, l.campaign.summary, journal.map((j) => j.text), rows.reverse().map((r) => `${r.speakerName}: ${r.text}`), this.marks(l)),
        { temperature: 0.6, maxTokens: 700 },
      );
      // One fate per hero, named as the table knows them; whatever else the model wrote is dropped. A whole first name may stand for the full one ("Ola" for "Ola z Brzegu"), never a part of a word ("Ola" in "Olaf").
      const norm = (x: string) => x.trim().toLowerCase();
      const fates = heroes.flatMap((hero) => {
        const f = raw.fates.find((x) => norm(x.hero) === norm(hero)) ?? raw.fates.find((x) => norm(x.hero).split(/\s+/)[0] === norm(hero).split(/\s+/)[0]);
        return f?.text.trim() ? [{ hero, text: mendWords(f.text.trim()) }] : [];
      });
      // Shown on the screens as written, so mended here, not only when read aloud.
      const finale = { epilogue: mendWords(raw.epilogue.trim()), fates, legacy: raw.legacy.map((x) => x.trim()).filter(Boolean).slice(0, LEGACY_FACTS) };
      const completedAt = new Date();
      await this.campaigns.update(id, { completedAt, finale });
      Object.assign(l.campaign, { completedAt, finale });
      const entry = await this.journal.save(this.journal.create({ campaignId: id, seat: 'all', kind: 'chronicle', text: `Epilog. ${finale.epilogue}` }));
      this.bus.toCampaign(id, 'journal.added', { id: Number(entry.id), seat: 'all', kind: 'chronicle', text: entry.text, createdAt: entry.createdAt.toISOString() });
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'finale', payload: {} }));
      this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: false });
      this.bus.toCampaign(id, 'campaign.completed', { title: l.bundle.campaign.pack.title, epilogue: finale.epilogue, fates });
      try {
        await this.narrator.speak(l, turnId, [{ speaker: 'narrator', text: `Epilog. ${finale.epilogue}` }, ...fates.map((f) => ({ speaker: 'narrator', text: f.text }))], 'recap');
      } catch (e) {
        // The epilogue is written and on the screen; only the reading failed.
        this.log.warn(`reading the epilogue failed: ${(e as Error).message}`);
      }
      return { epilogue: finale.epilogue, fates };
    } catch (e) {
      this.log.warn(`finale failed: ${(e as Error).message}`);
      throw e;
    } finally {
      this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: false });
      this.bus.toCampaign(id, 'narration.done', { turnId });
    }
  }

  /** Every lasting change the heroes left, as "Place: change." lines. */
  private marks(l: Loaded): string[] {
    return Object.entries(l.campaign.placeNotes ?? {}).flatMap(([loc, notes]) => {
      const name = l.bundle.campaign.locations.find((x) => x.id === loc)?.name ?? loc;
      return notes.map((n) => `${name}: ${n}`);
    });
  }

  /** Folds tonight's events into the summary, writes the chronicle entry and ends the evening with a hook. */
  async endSession(l: Loaded): Promise<Chronicle | null> {
    const id = l.campaign.id;
    const turnId = randomUUID();
    const lastEnd = await this.events.findOne({ where: { campaignId: id, type: 'session.end' }, order: { id: 'DESC' } });
    const rows = await this.transcript.find({ where: { campaignId: id, channel: 'play', ...(lastEnd ? { createdAt: MoreThan(lastEnd.createdAt) } : {}) }, order: { id: 'DESC' }, take: SESSION_LINES });
    const lines = rows.reverse().map((r) => `${r.speakerName}: ${r.text}`);
    if (!lines.length) return null;
    this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: true, label: 'Kronikarz zapisuje wieczór' });
    try {
      const heroes = l.seats.filter(inStory).map((s) => s.character!.name);
      // The summary folds only what is not in it yet; the chronicle tells the whole evening.
      const lastFold = await this.events.findOne({ where: { campaignId: id, type: 'summary' }, order: { id: 'DESC' } });
      const unfolded = rows.filter((r) => BigInt(r.id) > BigInt(String(lastFold?.payload.upTo ?? '0')));
      const [summary, chronicle] = await Promise.all([
        unfolded.length ? foldMemory(this.llm, l.campaign.summary, unfolded.map((r) => `${r.speakerName}: ${r.text}`)) : Promise.resolve(l.campaign.summary),
        this.llm.json(chronicleSchema, chronicleMessages(l.bundle.world.world.name, heroes, l.campaign.summary, lines), { temperature: 0.7, maxTokens: 400 }),
      ]);
      l.campaign.summary = summary.trim();
      await this.campaigns.update(id, { summary: l.campaign.summary });
      if (unfolded.length) await this.events.save(this.events.create({ campaignId: id, turnId, type: 'summary', payload: { upTo: unfolded.at(-1)!.id } }));
      const entry = await this.journal.save(this.journal.create({ campaignId: id, seat: 'all', kind: 'chronicle', text: `${chronicle.title.trim().replace(/\.$/, '')}. ${chronicle.text.trim()}` }));
      this.bus.toCampaign(id, 'journal.added', { id: Number(entry.id), seat: 'all', kind: 'chronicle', text: entry.text, createdAt: entry.createdAt.toISOString() });
      await this.events.save(this.events.create({ campaignId: id, turnId, type: 'session.end', payload: { title: chronicle.title } }));
      this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: false });
      await this.narrator.speak(l, turnId, [{ speaker: 'narrator', text: `Na dziś to koniec. ${chronicle.teaser.trim()}` }], 'recap');
      return chronicle;
    } catch (e) {
      this.log.warn(`end of session failed: ${(e as Error).message}`);
      throw e;
    } finally {
      this.bus.toCampaign(id, 'gm.thinking', { turnId, thinking: false });
      this.bus.toCampaign(id, 'narration.done', { turnId });
    }
  }
}
