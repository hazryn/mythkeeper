import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { amountIn, fold, npcBioAnswerSchema, type Npc, type NpcBio } from '@mythkeeper/engine';
import { Campaign, NpcState, TranscriptEntry } from '../entities';
import { npcBioMessages } from '../llm/prompts';
import { OllamaService } from '../llm/ollama.service';
import { castFor, withExtras } from './cast';
import { Loaded, SessionService } from './session.service';

/** Words too common to tell people apart ("mężczyzna" is half the bar). */
const COMMON = new Set(['mezczyzna', 'kobieta', 'czlowiek', 'postac', 'osoba', 'facet', 'chlopak', 'dziewczyna', 'starszy', 'mlody', 'mloda', 'wysoki', 'wysoka', 'niski', 'niska', 'potezny', 'potezna']);

/** The stems by which the story may call a person: the parts of the name, the aliases, the stranger's label and the role, each long enough to mean something. */
export function callsOf(n: Pick<Npc, 'name' | 'stranger' | 'given' | 'family' | 'aliases' | 'role'>): string[] {
  const words = [n.name, n.stranger ?? '', n.given ?? '', n.family ?? '', ...n.aliases, n.role]
    .join(' ')
    .split(/[^\p{L}]+/u)
    .map(fold)
    .filter((w) => w.length >= 4 && !COMMON.has(w));
  return [...new Set(words.map((w) => w.slice(0, Math.max(4, w.length - 2))))];
}

/** The person of the scene a line about money is about: the one it names most, or the only one there; null when it cannot be told. */
export function counterpart(quote: string, people: { id: string; calls: string[] }[]): string | null {
  const q = fold(quote);
  const scored = people.map((p) => ({ id: p.id, n: p.calls.filter((c) => new RegExp(`(?<![a-z])${c}`).test(q)).length })).sort((a, b) => b.n - a.n);
  if (scored[0]?.n && scored[0].n > (scored[1]?.n ?? 0)) return scored[0].id;
  return people.length === 1 ? people[0]!.id : null;
}

/** Lines of the story read for one person's life: theirs and the narrator's about them, the latest. */
const BIO_LINES = 14;

/**
 * Who the people of a story are beyond their role (16.12.2026: every person read flat). A person in the scene without a life of their own (an extra the story brought in, a cast member the pack left without one) gets one written by the GM model after the turn, one person at a time, kept in npc_states.bio; an extra also gets the character and humour it lacked.
 */
@Injectable()
export class BioService {
  private readonly log = new Logger(BioService.name);
  /** Per campaign: the writing in progress, so one person is written at a time and the card is not asked twice. */
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    private readonly session: SessionService,
    private readonly llm: OllamaService,
    @InjectRepository(NpcState) private readonly states: Repository<NpcState>,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
  ) {}

  /** Writes the lives the people in the scene lack, after the turn. Returns at once; the work is tracked by the session. */
  writeMissing(l: Loaded): void {
    const id = l.campaign.id;
    if (this.running.has(id)) return;
    const work = this.session.track(this.writeAll(l)).finally(() => this.running.delete(id));
    this.running.set(id, work);
  }

  private async writeAll(l: Loaded): Promise<void> {
    const present = this.session.npcsPresent(l).filter((n) => !n.bio);
    if (!present.length) return;
    const known = new Set((await this.states.find({ where: { campaignId: l.campaign.id, npcId: In(present.map((n) => n.id)) } })).filter((s) => s.bio).map((s) => s.npcId));
    for (const n of present.filter((x) => !known.has(x.id))) {
      try {
        await this.write(l, n);
      } catch (e) {
        this.log.warn(`life of ${n.id} not written: ${(e as Error).message}`);
      }
    }
  }

  /**
   * What people carry (16.12.2026: a worker in overalls paid 100 for a slip of paper, a barman 100 000 for a tip). Money the story hands the hero comes out of the payer's pocket: no more than they have on them, unless it is a sum the story itself holds out (the 50 000 for the chip) and the hero hands something over for it (`handed`); what the hero pays someone goes into theirs. The payer is the person the money line names, or the only one in the scene; someone without a life written yet, or a line that names nobody, is let be. Returns the money entries that stay.
   */
  async purses<T extends { seat: string; delta: number; evidence: string }>(l: Loaded, narration: string, coins: T[], drop: (why: string, entry: T) => boolean, handed = true): Promise<T[]> {
    const present = this.session.npcsPresent(l).filter((n) => !(l.campaign.companions ?? []).includes(n.id));
    if (!coins.length || !present.length) return coins;
    const rows = await this.states.find({ where: { campaignId: l.campaign.id, npcId: In(present.map((n) => n.id)) } });
    const bioOf = (id: string) => rows.find((r) => r.npcId === id)?.bio ?? present.find((n) => n.id === id)?.bio ?? null;
    const people = present.map((n) => ({ id: n.id, calls: callsOf(n) }));
    const story = JSON.stringify(l.bundle.campaign.pack);
    const sentences = narration.match(/[^.!?…\n]+[.!?…]*/g) ?? [];
    const changed = new Map<string, number>();
    const kept: T[] = [];
    for (const c of coins) {
      const line = sentences.find((x) => fold(x).includes(fold(c.evidence).slice(0, 40))) ?? c.evidence;
      // The one who says the line pays: "ines: Dobrze. Przelew 50 000 kredytów został zainicjowany" names nobody, and with three people about the 50 000 went through unchecked (pe-c04, 17.12.2026).
      const speaker = narration.split('\n').find((x) => fold(x).includes(fold(c.evidence).slice(0, 40)))?.match(/^([^:\n]+):/)?.[1]?.trim();
      const who = c.evidence === 'kwota z rejestru sceny' ? null : speaker && present.some((n) => n.id === speaker) ? speaker : counterpart(`${line} ${c.evidence}`, people);
      const bio = who ? bioOf(who) : null;
      if (!who || !bio) {
        kept.push(c);
        continue;
      }
      const cash = changed.get(who) ?? bio.cash;
      if (c.delta > 0 && c.delta > cash && !(c.delta >= 1000 && amountIn(story, c.delta))) {
        drop(`${who} ma przy sobie tylko ${cash}`, c);
        continue;
      }
      // The story's sum pays for what it is promised for: Ines did not hand over the 50 000 for the chip as a refund for a cup of coffee the hero drank (ha-a38, 16.12.2026).
      if (c.delta > 0 && c.delta > cash && !handed) {
        drop(`${who} płaci sumę ze zlecenia, a bohater niczego nie oddaje`, c);
        continue;
      }
      changed.set(who, Math.max(0, cash - c.delta));
      kept.push(c);
    }
    for (const [id, cash] of changed) {
      const bio = bioOf(id)!;
      if (bio.cash === cash) continue;
      const row = rows.find((r) => r.npcId === id);
      if (row) await this.states.update({ campaignId: l.campaign.id, npcId: id }, { bio: { ...bio, cash } });
      else await this.states.insert({ campaignId: l.campaign.id, npcId: id, attitude: present.find((n) => n.id === id)!.attitude, bonds: {}, met: false, bio: { ...bio, cash } });
      this.log.log(`purse of ${id}: ${bio.cash} -> ${cash} ${l.bundle.ruleset.terms.currencyShort}`);
    }
    return kept;
  }

  private async write(l: Loaded, n: Npc): Promise<void> {
    const t0 = Date.now();
    const label = n.stranger ?? n.name;
    // What they said, and what the narrator said about them by the words the story calls them.
    const calls = [n.name, n.stranger ?? '', ...n.aliases].filter((x) => x.length >= 4).map(fold);
    const lines = (await this.transcript.find({ where: { campaignId: l.campaign.id, channel: 'play' }, order: { id: 'DESC' }, take: 400, select: { id: true, speaker: true, speakerName: true, text: true } }))
      .filter((t) => t.speaker === n.id || (t.speaker === 'narrator' && calls.some((c) => fold(t.text).includes(c))))
      .slice(0, BIO_LINES)
      .reverse()
      .map((t) => `${t.speaker === n.id ? label : 'Narrator'}: ${t.text}`);
    const place = this.session.here(l);
    const date = this.session.clock(l);
    const a = await this.llm.json(
      npcBioAnswerSchema,
      npcBioMessages({ world: l.bundle.world.world.summary, place: place ? `${place.name}. ${place.description}` : 'nieznane', label, role: n.role, look: n.appearance, people: n.people ?? null, personality: n.personality, lines, currency: l.bundle.ruleset.terms.currencyShort, now: date ?? 'wieczór' }),
      { temperature: 0.7, maxTokens: 1100 },
    );
    const { personality, humor, ...rest } = a;
    const bio: NpcBio = { ...rest, life: rest.life.replace(/\s*—\s*/g, ', ') };
    const row = await this.states.findOne({ where: { campaignId: l.campaign.id, npcId: n.id } });
    if (row) await this.states.update({ campaignId: l.campaign.id, npcId: n.id }, { bio });
    else await this.states.insert({ campaignId: l.campaign.id, npcId: n.id, attitude: n.attitude, bonds: {}, met: false, bio });
    // An extra had no character of its own: it gets the one written with its life. Read again, the cast may have grown meanwhile.
    if (!n.personality || !n.humor) {
      const fresh = await this.campaigns.findOne({ where: { id: l.campaign.id }, select: { id: true, extras: true } });
      if (fresh?.extras?.some((e) => e.id === n.id)) {
        const extras = fresh.extras.map((e) => (e.id === n.id ? { ...e, personality: e.personality || personality, humor: e.humor || humor } : e));
        await this.campaigns.update(l.campaign.id, { extras });
        l.campaign.extras = extras;
        const pack = this.session.packOf(l.campaign.packId);
        l.bundle = pack ? castFor(pack, l.campaign) : withExtras(l.bundle, extras);
      }
    }
    this.log.log(`life of ${n.id} written in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${bio.job}; ${bio.cash} ${l.bundle.ruleset.terms.currencyShort}; dziś: ${bio.today}`);
  }
}
