import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { buildCharacter, unletter, creatorDraftSchema, creatorFinalSchema, creatorRefineSchema, type AttributeKey, type CreatorRefine, type CreatorDraftView, type CreatorStage, type SeatNo } from '@mythkeeper/engine';
import { Character, Seat } from '../entities';
import type { CreatorState } from '../entities/seat.entity';
import { OllamaService } from '../llm/ollama.service';
import { CREATOR_ORDER, creatorExtractMessages, creatorFinalMessages, creatorRefineMessages, creatorSayMessages, creatorSurpriseMessages, describeDraft } from '../llm/prompts';
import { ImagesService } from '../images/images.service';
import { MediaService } from '../media/media.service';
import { Broadcaster } from './broadcaster.service';
import { ContentService } from '../content/content.service';
import { CONFIRM_NO, CONFIRM_YES, HERO_READY, SURPRISE, conceptExamples, creatorOptions, emptyDraft } from './creator.view';
import { NarratorService } from './narrator.service';
import { Loaded, SessionService } from './session.service';

export interface CreatorInput {
  text?: string;
  option?: string;
}

/** Normalises Polish text for loose matching of spoken answers against option labels. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Decides which question comes next: the first stage whose data is still missing. */
export function nextStage(d: CreatorDraftView): CreatorStage {
  if (!d.name || !d.concept) return 'concept';
  if (!d.archetype) return 'archetype';
  if (!d.ancestry) return 'ancestry';
  if (!d.strength) return 'strength';
  if (!d.appearance || !d.fear) return 'details';
  return 'confirm';
}

const FALLBACK_SAY: Record<CreatorStage, string> = {
  concept: 'Zanim zaczniemy, opowiedz mi o swoim bohaterze. Jak się nazywa i kim był, zanim trafił do tej historii?',
  archetype: 'Jaką ścieżkę wybierasz? Na telefonie masz do wyboru kilka ról.',
  ancestry: 'Z jakiego ludu pochodzi twój bohater?',
  strength: 'W czym twój bohater jest naprawdę dobry?',
  details: 'Jak wygląda twój bohater i czego się boi?',
  confirm: 'Czy tak ma zostać?',
  forging: 'Chwila. Wykuwam twojego bohatera.',
  done: '',
};

/**
 * Character creator: a short spoken interview. The stage machine lives here (deterministic, so a small model cannot derail it); the model only phrases the questions, understands free answers and writes the backstory. Numbers come from the engine.
 */
/** Word stems an option is said by in any case ("Łowcę", "Wędrowcem", "Siłą"): the name's longest word without its final vowels, and the "-iec" words with their dropped "ie". */
function stemsOf(name: string): string[] {
  const word = norm(name).split(' ').reduce((a, b) => (b.length > a.length ? b : a), '');
  const bare = word.replace(/[aeiouy]+$/, '');
  return [...new Set([bare.length >= 3 ? bare : word, word.replace(/iec$/, 'c')])];
}

/** The option the player names first ("Wybieram Łowcę, chcę działać w cieniu" is the hunter, not the shadow); whole words only, so "w cieniu" is never "Cień" by accident of letters inside another word. */
export function firstNamed<T extends { name: string }>(said: string, options: T[]): T | null {
  const keyed = options.map((o) => ({ o, stems: stemsOf(o.name) }));
  for (const w of norm(said).split(' ')) {
    const hit = keyed.find((k) => k.stems.some((s) => w.startsWith(s)));
    if (hit) return hit.o;
  }
  return null;
}

/** A player asking the GM to choose for them, in their own words. */
const SURPRISE_SAID = /\b(zaskocz|wymysl|zaproponuj|wybierz za mnie|ty wybierz|wybierz ty|obojetnie|wszystko jedno|dowolne|dowolny|dowolna|cokolwiek|losowo|losuj)/;
/** A player accepting the hero in their own words ("To brzmi super, podoba mi się"), unless the same breath asks for a change ("tak, ale zmień imię"). */
const YES_SAID = /\b(tak|jasne|pewnie|zgadza\w*|dobrze|ok|okej|oczywiscie|super|swietn\w*|idealn\w*|pasuje|podoba|zostaw\w*|wspanial\w*|ekstra|bomba|zgoda)\b/;
const CHANGE_SAID = /\b(nie|ale|zmien\w*|zamiast|wolal\w*|inna|inny|inne|popraw\w*)\b/;
export const acceptsHero = (said: string): boolean => YES_SAID.test(norm(said)) && !CHANGE_SAID.test(norm(said));

@Injectable()
export class CreatorService {
  private readonly log = new Logger(CreatorService.name);

  constructor(
    private readonly llm: OllamaService,
    private readonly narrator: NarratorService,
    private readonly session: SessionService,
    private readonly images: ImagesService,
    private readonly media: MediaService,
    private readonly bus: Broadcaster,
    private readonly content: ContentService,
    @InjectRepository(Seat) private readonly seats: Repository<Seat>,
    @InjectRepository(Character) private readonly characters: Repository<Character>,
  ) {}

  /** Portraits are painted on another machine, so they never wait for the GM's card. */
  get paintsAway(): boolean {
    return this.images.hasRemote;
  }

  async begin(l: Loaded, seat: Seat): Promise<void> {
    // The name given at the door is the hero's: the player is who they play.
    const state: CreatorState = { stage: 'concept', say: '', draft: { ...emptyDraft(), name: seat.playerName?.trim() || null }, history: [] };
    seat.creator = state;
    await this.ask(l, seat, '');
  }

  /** Returns true when the hero is finished. With a deferred portrait the caller paints it later (mid-game the GPU belongs to the scene that brings the hero in). */
  async answer(l: Loaded, seat: Seat, input: CreatorInput, deferPortrait = false): Promise<boolean> {
    const state = seat.creator;
    if (state?.stage === 'done' && state.ready === false) return this.polish(l, seat, input);
    if (!state || state.stage === 'done' || state.stage === 'forging') return state?.stage === 'done';
    const { ruleset } = l.bundle;
    const optionLabel = input.option ? (creatorOptions(l.bundle, this.content, state).find((o) => o.id === input.option)?.label ?? null) : null;
    const said = input.text?.trim() || optionLabel || '';
    if (said) state.history.push({ role: 'player', text: said });

    if (state.stage === 'confirm' && (input.option === CONFIRM_YES || (!input.option && acceptsHero(said)))) {
      await this.finalize(l, seat, deferPortrait);
      // The hero is made but not yet accepted: the player may still change it by voice.
      return false;
    }
    if (state.stage === 'confirm' && input.option === CONFIRM_NO) {
      state.say = 'Dobrze. Powiedz, co chcesz zmienić: imię, ścieżkę, lud, mocną stronę, wygląd albo lęk.';
      state.history.push({ role: 'gm', text: state.say });
      await this.save(l, seat, true);
      return false;
    }

    // "Zaskocz mnie", "wymyśl coś za mnie", "ty wybierz": said aloud, it is the same as the button.
    const update = await this.understand(l, state, input, said);
    const before = describeDraft(ruleset, state.draft);
    this.merge(l, state.draft, update);
    const changed = describeDraft(ruleset, state.draft) !== before;
    state.stage = nextStage(state.draft);
    await this.ask(l, seat, changed ? '' : 'Nie do końca zrozumiałem. ');
    return false;
  }

  private async understand(l: Loaded, state: CreatorState, input: CreatorInput, said: string): Promise<Partial<CreatorDraftView>> {
    const r = l.bundle.ruleset;
    const stage = state.stage;
    // "Zaskocz mnie" said aloud is the button, but an option named outright ("Sylvar, chyba że chcesz mnie zaskoczyć") wins over it.
    const named = input.option ? null : this.named(r, stage, said);
    if (named) return named;
    if (input.option === SURPRISE || (!input.option && SURPRISE_SAID.test(norm(said)))) {
      // Two players who both tap "surprise me" would otherwise often get the same favourite name of the model.
      const taken = l.seats.filter((s) => s.creator !== state).map((s) => s.character?.name ?? s.creator?.draft.name).filter((n): n is string => !!n);
      const picked = await this.llm.json(creatorDraftSchema, creatorSurpriseMessages(r, stage, state.draft, l.bundle.world.world, taken), { temperature: 1.0 }).catch((e) => {
        this.log.warn(`surprise failed: ${(e as Error).message}`);
        return this.randomPick(l, stage);
      });
      // A surprise past keeps the name the player chose.
      return state.draft.name ? { ...picked, name: null } : picked;
    }
    if (input.option?.startsWith('example-')) return this.fromConceptExample(said);
    if (input.option) {
      if (stage === 'archetype' && r.archetypes.some((a) => a.id === input.option)) return { archetype: input.option };
      if (stage === 'ancestry' && r.ancestries.some((a) => a.id === input.option)) return { ancestry: input.option };
      if (stage === 'strength' && r.attributes.some((a) => a.key === input.option)) return { strength: input.option as AttributeKey };
    }
    if (!said) return {};
    try {
      return await this.llm.json(creatorDraftSchema, creatorExtractMessages(r, stage, state.draft, said), { temperature: 0.2 });
    } catch (e) {
      this.log.warn(`extraction failed: ${(e as Error).message}`);
      return stage === 'concept' ? this.fromConceptExample(said) : {};
    }
  }

  /** Spoken answers that name an option do not need the model. */
  private named(r: Loaded['bundle']['ruleset'], stage: CreatorStage, said: string): Partial<CreatorDraftView> | null {
    if (stage === 'archetype') {
      const hit = firstNamed(said, r.archetypes);
      if (hit) return { archetype: hit.id };
    }
    if (stage === 'ancestry') {
      const hit = firstNamed(said, r.ancestries);
      if (hit) return { ancestry: hit.id };
    }
    if (stage === 'strength') {
      const hit = firstNamed(said, r.attributes);
      if (hit) return { strength: hit.key };
    }
    return null;
  }

  /** "Lira, była złodziejka, ..." -> name + concept without the model. */
  private fromConceptExample(text: string): Partial<CreatorDraftView> {
    const [name, ...rest] = text.split(',');
    const female = /a$/i.test(name.trim());
    return { name: name.trim(), concept: rest.join(',').trim() ? `${rest.join(',').trim().replace(/^./, (c) => c.toUpperCase())}.` : null, pronouns: female ? 'ona' : 'on' };
  }

  private randomPick(l: Loaded, stage: CreatorStage): Partial<CreatorDraftView> {
    const r = l.bundle.ruleset;
    const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
    if (stage === 'archetype') return { archetype: pick(r.archetypes).id };
    if (stage === 'ancestry') return { ancestry: pick(r.ancestries).id };
    if (stage === 'strength') return { strength: pick(r.attributes).key };
    if (stage === 'details') return { appearance: 'Blizna przez brew i za duży płaszcz po kimś, kogo już nie ma', fear: 'Głębokiej wody' };
    return this.fromConceptExample(pick(conceptExamples(l.bundle)));
  }

  /** Accepts only values valid for the ruleset; keeps what was known before when the model returns null. */
  private merge(l: Loaded, draft: CreatorDraftView, u: Partial<CreatorDraftView>): void {
    const r = l.bundle.ruleset;
    const text = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : null);
    draft.name = text(u.name, 60) ?? draft.name;
    draft.concept = text(u.concept, 300) ?? draft.concept;
    draft.appearance = text(u.appearance, 300) ?? draft.appearance;
    draft.fear = text(u.fear, 200) ?? draft.fear;
    if (u.archetype && r.archetypes.some((a) => a.id === u.archetype)) draft.archetype = u.archetype;
    if (u.ancestry && r.ancestries.some((a) => a.id === u.ancestry)) draft.ancestry = u.ancestry;
    if (u.strength && r.attributes.some((a) => a.key === u.strength)) draft.strength = u.strength;
    if (u.pronouns) draft.pronouns = u.pronouns;
  }

  private async ask(l: Loaded, seat: Seat, prefix: string): Promise<void> {
    const state = seat.creator!;
    let say: string;
    try {
      say = unletter(
        (await this.llm.complete(creatorSayMessages(l.bundle.ruleset, state.stage, state.draft, state.history, l.campaign.tone, l.bundle.world.world.name, conceptExamples(l.bundle)), { maxTokens: 160, temperature: 0.8 }))
          .replace(/^\s*(NARRATOR|MG|Mistrz Gry)\s*:\s*/i, '')
          .replace(/[*_#]/g, '')
          .trim(),
      );
      if (!say) say = FALLBACK_SAY[state.stage];
    } catch (e) {
      this.log.warn(`creator say failed: ${(e as Error).message}`);
      say = FALLBACK_SAY[state.stage];
    }
    state.say = `${prefix}${say}`.trim();
    state.history.push({ role: 'gm', text: state.say });
    state.history = state.history.slice(-12);
    await this.save(l, seat, true);
  }

  private async save(l: Loaded, seat: Seat, speak: boolean): Promise<void> {
    await this.seats.update(seat.id, { creator: seat.creator });
    await this.session.broadcast(l.campaign.id);
    if (speak && seat.creator?.say) await this.narrator.speak(l, randomUUID(), [{ speaker: 'narrator', text: seat.creator.say }], 'creator');
  }

  private async finalize(l: Loaded, seat: Seat, deferPortrait: boolean): Promise<void> {
    const state = seat.creator!;
    const { ruleset, world } = l.bundle;
    state.stage = 'forging';
    state.say = FALLBACK_SAY.forging;
    await this.save(l, seat, false);

    const d = state.draft;
    let final;
    try {
      final = await this.llm.json(creatorFinalSchema, creatorFinalMessages(ruleset, d, world.world.summary, world.world.artStyle), { temperature: 0.8, maxTokens: 900 });
    } catch (e) {
      this.log.warn(`final failed, using the draft: ${(e as Error).message}`);
      final = {
        name: d.name!,
        archetype: d.archetype!,
        ancestry: d.ancestry!,
        strength: d.strength!,
        pronouns: d.pronouns ?? 'on',
        concept: d.concept ?? '',
        backstory: d.concept ?? '',
        appearance: d.appearance ?? '',
        personality: '',
        fear: d.fear ?? '',
        goal: 'Przetrwać to, co przyniesie noc.',
        portraitPrompt: `portrait of a ${world.world.gm.hero}, ${d.appearance ?? ''}`,
        reveal: `Oto ${d.name}.`,
      };
    }
    const sheet = buildCharacter(ruleset, {
      name: d.name ?? final.name,
      archetype: d.archetype ?? final.archetype,
      ancestry: d.ancestry ?? final.ancestry,
      strength: d.strength ?? final.strength,
      extraSkills: [],
      profile: { concept: final.concept, backstory: final.backstory, appearance: final.appearance, personality: final.personality, fear: final.fear, goal: final.goal, pronouns: d.pronouns ?? final.pronouns },
    });
    const character = await this.characters.save(
      this.characters.create({ rulesetId: ruleset.id, worldId: world.world.id, name: sheet.name, sheet, portrait: null, portraitPrompt: final.portraitPrompt, portraitPending: true }),
    );
    seat.characterId = character.id;
    seat.character = character;
    // Player and hero go by one name: if the hero was renamed on the way, the seat follows.
    seat.playerName = character.name;
    state.stage = 'done';
    state.ready = false;
    state.say = final.reveal;
    await this.seats.update(seat.id, { characterId: character.id, creator: state, playerName: character.name });
    await this.session.broadcast(l.campaign.id);
    await this.narrator.speak(l, randomUUID(), [{ speaker: 'narrator', text: final.reveal }], 'creator');
    // Mid-game the local card belongs to the scene; a portrait painted on another machine can start right away.
    if (!deferPortrait || this.images.hasRemote) void this.renderPortrait(l.campaign.id, seat.seatNo, character, world.world.artStyle);
  }

  /** A finished hero before the story: "ready" lets the story start, anything said changes the hero (looks, past, strengths) and repaints the portrait when the looks change. True once ready. */
  private async polish(l: Loaded, seat: Seat, input: CreatorInput): Promise<boolean> {
    const state = seat.creator!;
    if (input.option === HERO_READY) {
      state.ready = true;
      await this.seats.update(seat.id, { creator: state });
      await this.session.broadcast(l.campaign.id);
      return true;
    }
    const said = input.text?.trim();
    const character = seat.character;
    if (!said || !character) return false;
    const { ruleset, world } = l.bundle;
    const d = state.draft;
    const sheet = character.sheet;
    state.history.push({ role: 'player', text: said });
    this.bus.toCampaign(l.campaign.id, 'gm.thinking', { turnId: `polish-${seat.seatNo}`, thinking: true, label: 'Mistrz Gry poprawia bohatera' });
    let r: CreatorRefine;
    try {
      r = await this.llm.json(creatorRefineSchema, creatorRefineMessages(ruleset, { name: sheet.name, archetype: sheet.archetype, ancestry: sheet.ancestry, strength: d.strength ?? '', profile: { ...sheet.profile } }, character.portraitPrompt ?? '', said, world.world.summary), { temperature: 0.5, maxTokens: 900 });
    } catch (e) {
      this.log.warn(`polish failed: ${(e as Error).message}`);
      state.say = 'Nie do końca zrozumiałem, co zmienić. Powiedz to jeszcze raz, prościej.';
      await this.save(l, seat, true);
      return false;
    } finally {
      this.bus.toCampaign(l.campaign.id, 'gm.thinking', { turnId: `polish-${seat.seatNo}`, thinking: false });
    }
    const archetype = r.archetype && ruleset.archetypes.some((a) => a.id === r.archetype) ? r.archetype : sheet.archetype;
    const ancestry = r.ancestry && ruleset.ancestries.some((a) => a.id === r.ancestry) ? r.ancestry : sheet.ancestry;
    const strength = r.strength ?? d.strength ?? null;
    const name = r.name.trim() || sheet.name;
    const profile = { concept: r.concept, backstory: r.backstory, appearance: r.appearance, personality: r.personality, fear: r.fear, goal: r.goal, pronouns: sheet.profile.pronouns };
    // New choices build the sheet anew (attributes, skills, gear follow the path); words alone only change the profile.
    const rebuilt = archetype !== sheet.archetype || ancestry !== sheet.ancestry || (strength && strength !== d.strength);
    character.sheet = rebuilt && strength ? buildCharacter(ruleset, { name, archetype, ancestry, strength, extraSkills: [], profile }) : { ...sheet, name, profile };
    character.name = name;
    Object.assign(d, { name, archetype, ancestry, strength, appearance: r.appearance, fear: r.fear, concept: r.concept });
    const repaint = r.repaint || r.appearance !== sheet.profile.appearance;
    if (repaint) {
      character.portraitPrompt = r.portraitPrompt;
      character.portraitPending = true;
    }
    await this.characters.update(character.id, { name, sheet: character.sheet, portraitPrompt: character.portraitPrompt, portraitPending: character.portraitPending });
    seat.playerName = name;
    await this.seats.update(seat.id, { playerName: name });
    state.say = r.say;
    state.history.push({ role: 'gm', text: r.say });
    await this.save(l, seat, true);
    if (repaint) void this.renderPortrait(l.campaign.id, seat.seatNo, character, world.world.artStyle);
    return false;
  }

  /** The hero's people as a picture needs it ("anthropomorphic wolf person, ..."), or nothing for humans. */
  private lookOf(character: Character): string {
    try {
      const look = this.content.ruleset(character.rulesetId).ancestries.find((a) => a.id === character.sheet.ancestry)?.look;
      return look ? `${look}, ` : '';
    } catch {
      return '';
    }
  }

  renderPortrait(campaignId: string, seatNo: SeatNo, character: Character, artStyle: string): Promise<void> {
    return this.session.track(this.paintPortrait(campaignId, seatNo, character, artStyle));
  }

  private async paintPortrait(campaignId: string, seatNo: SeatNo, character: Character, artStyle: string): Promise<void> {
    try {
      const png = await this.images.render(`${this.lookOf(character)}${character.portraitPrompt}, head and shoulders portrait, looking at the viewer. ${artStyle}`);
      const url = await this.media.save(`characters/${character.id}/portrait-${Date.now()}.png`, png);
      await this.characters.update(character.id, { portrait: url, portraitPending: false });
      this.bus.toCampaign(campaignId, 'asset.ready', { kind: 'portrait', heroId: character.id, url });
    } catch (e) {
      this.log.warn(`portrait for seat ${seatNo} failed: ${(e as Error).message}`);
      // Fall back to the archetype painting, so the table never shows an empty frame; the player can ask for a new portrait later.
      const art = this.content.ruleset(character.rulesetId).archetypes.find((a) => a.id === character.sheet.archetype)?.art;
      const fallback = character.portrait ?? this.content.assetUrl(this.content.rulesetDir(character.rulesetId), art);
      await this.characters.update(character.id, { portraitPending: false, portrait: fallback });
    }
    await this.session.broadcast(campaignId);
  }
}
