import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CHAPTER_XP, gainXp, nearDuplicate, type SeatNo } from '@mythkeeper/engine';
import { Campaign, Character, GameEvent, JournalEntry } from '../entities';
import { Broadcaster } from './broadcaster.service';
import { NarratorService } from './narrator.service';
import { Loaded, SessionService, inStory } from './session.service';
import { PACE_PUSH } from '../llm/prompts';

/** Player actions needed between two milestones, so a chatty model cannot hand out a level per sentence. */
export const MILESTONE_GAP = 3;
/** Player actions a chapter needs at least before the model may close it. */
export const CHAPTER_MIN_TURNS = 10;

const ORDINALS = ['pierwszy', 'drugi', 'trzeci', 'czwarty', 'piąty', 'szósty', 'siódmy', 'ósmy', 'dziewiąty', 'dziesiąty'];

/** "II. Zgaszone okna" -> "Zgaszone okna": the numeral is spoken as a word instead. */
export function bareTitle(title: string): string {
  return title.replace(/^[IVXLC]+\.\s*/, '').trim();
}

/**
 * Story progress: milestones give experience (never kills), a reached chapter goal opens the next chapter and is worth more. Guards keep the model from rushing either.
 */
@Injectable()
export class ProgressService {
  private readonly log = new Logger(ProgressService.name);

  constructor(
    private readonly session: SessionService,
    private readonly narrator: NarratorService,
    private readonly bus: Broadcaster,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(Character) private readonly characters: Repository<Character>,
    @InjectRepository(GameEvent) private readonly events: Repository<GameEvent>,
    @InjectRepository(JournalEntry) private readonly journal: Repository<JournalEntry>,
  ) {}

  /** Marks the start of a chapter in the journal, so the phone and the chronicle can tell the story in its parts. */
  async chapterEntry(l: Loaded, title: string): Promise<void> {
    const entry = await this.journal.save(this.journal.create({ campaignId: l.campaign.id, seat: 'all', kind: 'chapter', text: title }));
    this.bus.toCampaign(l.campaign.id, 'journal.added', { id: Number(entry.id), seat: 'all', kind: 'chapter', text: entry.text, createdAt: entry.createdAt.toISOString() });
  }

  async milestone(l: Loaded, turnId: string, text: string): Promise<boolean> {
    const name = text.trim().replace(/\.$/, '');
    if (!name) return false;
    // The model likes to name the same feat again a few turns later ("Zatrzymanie Serca", then "Zatrzymanie Serca Splotu"): once is a milestone, twice is a farm.
    const earlier = await this.journal.find({ where: { campaignId: l.campaign.id, kind: 'milestone' }, select: { text: true } });
    if (nearDuplicate(name, earlier.map((e) => e.text))) return false;
    const since = await this.session.actionsSince(l.campaign.id, 'milestone');
    if (since.found && since.count < MILESTONE_GAP) return false;
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'milestone', payload: { text: name } }));
    const entry = await this.journal.save(this.journal.create({ campaignId: l.campaign.id, seat: 'all', kind: 'milestone', text: name }));
    this.bus.toCampaign(l.campaign.id, 'journal.added', { id: Number(entry.id), seat: 'all', kind: 'milestone', text: entry.text, createdAt: entry.createdAt.toISOString() });
    await this.award(l, 1, name);
    return true;
  }

  /** A hero who joins a story under way starts with the experience of the least seasoned companion, so the party stays one party. */
  async catchUp(l: Loaded, seatNo: SeatNo): Promise<void> {
    const hero = l.seats.find((s) => s.seatNo === seatNo)?.character;
    const others = l.seats.filter((s) => s.seatNo !== seatNo && s.character).map((s) => s.character!.sheet.xp);
    if (!hero || !others.length) return;
    const behind = Math.min(...others) - hero.sheet.xp;
    if (behind <= 0) return;
    gainXp(l.bundle.ruleset, hero.sheet, behind);
    await this.characters.update(hero.id, { sheet: hero.sheet });
  }

  /** Gives every hero experience and announces each level gained. */
  async award(l: Loaded, xp: number, reason: string): Promise<void> {
    const ruleset = l.bundle.ruleset;
    // Only the heroes in the story now earn what it gives; one who stepped out catches up on coming back.
    for (const seat of l.seats.filter(inStory)) {
      const c = seat.character!;
      const ups = gainXp(ruleset, c.sheet, xp);
      await this.characters.update(c.id, { sheet: c.sheet });
      for (const up of ups) {
        this.bus.toCampaign(l.campaign.id, 'hero.levelup', { seatNo: seat.seatNo as SeatNo, heroName: c.name, level: up.level, hpGain: up.hpGain, points: up.points, reason });
        await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId: null, type: 'levelup', payload: { heroId: c.id, ...up } }));
      }
    }
  }

  /**
   * The model says the chapter goal is reached: open the next chapter if enough has happened in this one. Returns 'end' when the last chapter closed.
   * When the heroes ran ahead of the plot (`ahead` names a later chapter whose goal the story already reached), every chapter up to that one closes at once, so a story the table has already solved does not wait for goals that are behind it.
   */
  async chapterDone(l: Loaded, turnId: string, ahead: string | null = null, confirm?: (chapterId: string) => Promise<boolean>): Promise<'chapter' | 'end' | null> {
    // The story is over (the table may have closed it by hand): nothing left to close.
    if (l.campaign.completedAt) return null;
    const chapters = l.bundle.campaign.pack.chapters;
    // An id the pack no longer has (content edited mid-campaign) counts as the first chapter, as the prompts already show it.
    const index = Math.max(0, chapters.findIndex((c) => c.id === l.campaign.chapterId));
    // The campaign's last chapter closes once; after that the model may keep saying "done" without effect.
    const last = await this.events.findOne({ where: { campaignId: l.campaign.id, type: 'chapter' }, order: { id: 'DESC' } });
    if (last && last.payload.done && last.payload.next === null) return null;
    const since = await this.session.actionsSince(l.campaign.id, 'chapter');
    // A chapter the heroes jumped into is partly played already: the story that got them there happened in the chapters they ran past.
    const landed = Array.isArray(since.last?.closed) && (since.last.closed as unknown[]).length > 1;
    if (since.count < MILESTONE_GAP) return null;
    const lastOne = index === chapters.length - 1;
    if (since.count < CHAPTER_MIN_TURNS && !landed) {
      // The last chapter may end as soon as its climax happened, if a second look finds the event: nobody should sift ashes for ten turns waiting for the epilogue. Earlier chapters keep the full floor.
      if (!lastOne || !confirm || !(await confirm(chapters[index].id))) return null;
    } else if (lastOne && confirm && !(await confirm(chapters[index].id))) {
      // The end cannot be taken back: the scribe's word alone is not enough, however long the chapter ran. The GM asking "will you say his name?" is no name said.
      return null;
    } else if (!lastOne && confirm && since.count < PACE_PUSH && !(await confirm(chapters[index].id))) {
      // An earlier chapter on the scribe's word alone closed while the heroes ate soup in a bar, the terminal still locked: a second look first. A chapter that has run long closes on the scribe's word, so the story never stalls.
      return null;
    }
    // The guards above passed, so the second look costs a model call only when it can change something; a "no" still closes the current chapter.
    const claimed = ahead ? chapters.findIndex((c) => c.id === ahead) : -1;
    const reached = claimed > index && (!confirm || (await confirm(chapters[claimed].id))) ? claimed : -1;
    const upTo = reached > index ? reached : index;
    const done = chapters[upTo];
    const next = chapters[upTo + 1];
    const closed = chapters.slice(index, upTo + 1);
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'chapter', payload: { done: done?.id ?? null, next: next?.id ?? null, closed: closed.map((c) => c.id) } }));
    // Every closed chapter counts, so running ahead never costs the heroes the experience the slow road would have given.
    await this.award(l, CHAPTER_XP * closed.length, closed.length > 1 ? `koniec rozdziałów ${closed.map((c) => bareTitle(c.title)).join(', ')}` : `koniec rozdziału ${bareTitle(done.title)}`);
    if (!next) {
      // A story that ran ahead to its end stands on its last chapter, not on the one it skipped.
      if (done && l.campaign.chapterId !== done.id) {
        l.campaign.chapterId = done.id;
        await this.campaigns.update(l.campaign.id, { chapterId: done.id });
      }
      const entry = await this.journal.save(this.journal.create({ campaignId: l.campaign.id, seat: 'all', kind: 'milestone', text: `Koniec kampanii: ${l.bundle.campaign.pack.title}` }));
      this.bus.toCampaign(l.campaign.id, 'journal.added', { id: Number(entry.id), seat: 'all', kind: 'milestone', text: entry.text, createdAt: entry.createdAt.toISOString() });
      return 'end';
    }
    // The chapter goals the heroes reached stay on the screens a while, struck out, before the next chapter's goal takes the lead.
    const reachedGoals = closed.filter((c) => c.objective && !(l.campaign.goals ?? []).some((g) => g.done && g.text === c.objective)).map((c, i) => ({ id: Math.max(0, ...(l.campaign.goals ?? []).map((g) => g.id)) + 1 + i, kind: 'main' as const, text: c.objective!, done: true, doneAt: new Date().toISOString() }));
    l.campaign.chapterId = next.id;
    if (reachedGoals.length) l.campaign.goals = [...(l.campaign.goals ?? []), ...reachedGoals];
    await this.campaigns.update(l.campaign.id, { chapterId: next.id, ...(reachedGoals.length ? { goals: l.campaign.goals } : {}) });
    await this.chapterEntry(l, next.title);
    const number = upTo + 2;
    this.bus.toCampaign(l.campaign.id, 'chapter.started', { number, title: next.title, objective: next.objective ?? null });
    await this.session.broadcast(l.campaign.id);
    const spoken = `Tu kończy się rozdział ${ORDINALS[index] ?? String(index + 1)}. Rozdział ${ORDINALS[number - 1] ?? String(number)}: ${bareTitle(next.title)}.`;
    try {
      // An interlude, not a GM turn: kept out of the 'play' channel so "the GM's previous turn" still means the story.
      await this.narrator.speak(l, randomUUID(), [{ speaker: 'narrator', text: spoken }], 'recap');
    } catch (e) {
      this.log.warn(`chapter line failed: ${(e as Error).message}`);
    }
    return 'chapter';
  }
}
