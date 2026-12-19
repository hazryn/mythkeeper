import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  OUTCOME_LABELS,
  fold,
  POTION_HEAL,
  activeFoes,
  addStrain,
  applyDamage,
  explainCheck,
  findFoe,
  foesTurn,
  hazardDamage,
  heal,
  healerUsesLeft,
  heroActed,
  heroAttack,
  heroCondition,
  isEncounterOver,
  mentions,
  pickWeapon,
  weaponAttack,
  potionCount,
  rest,
  shortRest,
  resolveCheck,
  rollDice,
  rollDie,
  skillBonus,
  skillName,
  spellAttack,
  startEncounter,
  HOLD_DC,
  personFoe,
  type Enemy,
  type Might,
  type Reaction,
  woundLabel,
  HEALER_ABILITY,
  isOffensiveSchool,
  type AttackRoll,
  type CheckResult,
  type Edge,
  type Encounter,
  type FoeStrike,
  type Interpretation,
  type Rng,
  type SeatNo,
  findKnownSpell,
  allSchools,
  elixirCount,
  giveElixir,
  settleTrade,
  purse,
  type Elixir,
  type Ruleset,
  itemEntry,
  itemStack,
  names,
  yesOf,
} from '@mythkeeper/engine';
import { Not } from 'typeorm';
import { Campaign, Character, GameEvent, Seat, TranscriptEntry } from '../entities';
import { breakInCheck, isCheckNeeded, needlessCheck } from '../llm/prompts';
import { Broadcaster } from './broadcaster.service';
import { Loaded, SessionService, inStory } from './session.service';
import { sameThingName, talksToNobody } from './belongings';

export interface Resolution {
  check: { skillName: string; dc: number; result: CheckResult } | null;
  /** Facts decided by the engine, in order, for the GM to narrate. */
  effects: string[];
}

const MAX_FOES = 4;

/** Words that mean the ruleset's healing potion ("mikstur|eliksir|napar|wywar" in d20 Mythkeeper), as a pattern. */
const potionRe = (r: Ruleset) => new RegExp(r.terms.potionWords, 'iu');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The rules side of a player's action: skill checks, attacks, foes' turns, healing, rest and Echo strain. Every number comes from the engine; the GM only gets the facts to narrate. Changes are saved before the narration starts, so the GM narrates the state after the roll, but the screens get them only once the narration has been heard (Broadcaster.conceal): the roll's outcome is the narrator's to tell.
 */
/** Whether a "thing" the scribe reports is money: coins, a purse, a pouch of them. */
export function isMoney(name: string): boolean {
  return /(?<!\p{L})(monet|sakiewk|mieszek|mieszk|pieniąd|pieniędz|grosz|banknot|kredyt|portfel|gotówk|koron[aey]?\s+(?:srebrn|miedzian|złot))/iu.test(name);
}

/** Words of shooting in a player's attack, folded. */
const SHOOTS = /(?<![a-z])(?:strzel\w*|wystrzel\w*|pistolet\w*|karabin\w*|rewolwer\w*|blaster\w*|luk\w*|kusz\w*|celuj\w*)(?![a-z])/;
/** Skills that work on a listener: with nobody to hear, they have nothing to roll against. */
const SWAYING = new Set(['persuasion', 'intimidation', 'deception']);
/** A person as the target of a blow or a grab, in the player's words (folded): "zabijam barmana", "wyrywam mu telefon", "zabieram postaci w kapturze broń", "zabijam wszystkich w barze". */
const PERSON = /(?<![a-z])(?:barman\w*|kelner\w*|ochroniarz\w*|straznik\w*|robotnik\w*|pracownik\w*|sprzedaw\w*|handlarz\w*|kierowc\w*|wlasciciel\w*|pasazer\w*|klient\w*|postac\w*|sylwetk\w*|facet\w*|gosc\w*|typa|typow|typowi|mezczyzn\w*|kobiet\w*|dziewczyn\w*|chlopak\w*|przechodni\w*|przechodzien|czlowiek\w*|ludzi\w*|wszystk\w*|kazd\w*|go|mu|ja|jej|jego|nim|niego|niej|ich|im)(?![a-z])/;
/** Taking a thing out of someone's hands rather than hitting them: deft fingers, not strength. */
const SNATCH = /(?<![a-z])(?:wyrw\w*|wyrywa\w*|zabier\w*|zabra\w*|odbier\w*|odebra\w*|kradn\w*|ukras\w*|zgarn\w*|wytrac\w*)(?![a-z])/;
/** The hero's own shot, not the foe's ("zanim strzeli" is the hooded figure about to fire). */
const OWN_SHOT = /(?<![a-z])(?:strzelam|strzele|wystrzel\w*|oddaje strzal|pociagam za spust|naciskam spust|puszczam serie)(?![a-z])/;
/** A gun held on someone with an order: a threat, not a shot ("Celuję pistoletem w barmana i każę mu oddać kasę"). */
const AIMS = /(?<![a-z])(?:celuj\w*|mierz\w*|przystawiam\w*|wycelow\w*)(?![a-z])/;
const ORDERS = /(?<![a-z])(?:kaze|kazac|zadam|dawaj|oddaj\w*|rece do gory|na ziemie|lezec|klasc sie|nie ruszac|ani drgnij)(?![a-z])/;
/** Leaving the place, not moving about in it (folded). */
const WALKS_OUT = /(?<![a-z])(?:wychodze|wychodzimy|wybiegam\w*|uciekam\w*|opuszczam\w*|odchodze|odchodzimy|zwiewam\w*|wymykam\w*)(?![a-z])/;
/** A blow the interpreter took for talk: "Duszę Mayę", "Kopię barmana w krocze". */
export const BLOW = /(?<![a-z])(?:dusze|dusic|uderzam|uderze|bije|kopie|kopne|walne|wale|spoliczkuj\w*|policzkuj\w*|przywale|przywalam|popycham|pchnę|pchne|powalam|powale|rzucam sie na)(?![a-z])/;

/** The test for a blow, a grab, a shot or a gun held on a person when no fight runs, or null when the attack is not at a person. */
export function brawlSkill(text: string, target: string | null, people: readonly string[]): 'athletics' | 'sleight' | 'shot' | 'intimidation' | null {
  const said = fold(`${target ?? ''} ${text}`);
  if (!PERSON.test(said) && !people.some((p) => mentions(said, p))) return null;
  if (OWN_SHOT.test(fold(text))) return 'shot';
  if (AIMS.test(fold(text))) return ORDERS.test(fold(text)) ? 'intimidation' : null;
  return SNATCH.test(said) ? 'sleight' : 'athletics';
}

@Injectable()
export class MechanicsService {
  private readonly log = new Logger(MechanicsService.name);
  constructor(
    private readonly session: SessionService,
    private readonly bus: Broadcaster,
    @InjectRepository(Campaign) private readonly campaigns: Repository<Campaign>,
    @InjectRepository(Character) private readonly characters: Repository<Character>,
    @InjectRepository(GameEvent) private readonly events: Repository<GameEvent>,
    @InjectRepository(TranscriptEntry) private readonly transcript: Repository<TranscriptEntry>,
  ) {}

  private standing(l: Loaded): SeatNo[] {
    return l.seats.filter((s) => inStory(s) && s.character!.sheet.hp > 0).map((s) => s.seatNo as SeatNo);
  }

  async resolve(l: Loaded, seatNo: SeatNo, text: string, interp: Interpretation, turnId: string, rng: Rng): Promise<Resolution> {
    const seat = this.session.seat(l, seatNo);
    const hero = seat.character;
    const out: Resolution = { check: null, effects: [] };
    if (!hero) return out;
    const sheet = hero.sheet;
    const name = hero.name;
    const t = l.bundle.ruleset.terms;
    const healing = t.healingElixir;
    const helper = l.seats.some((s) => s.seatNo !== seatNo && inStory(s) && s.character!.sheet.hp > 0);
    const edge: Edge = interp.helped && helper ? 1 : 0;
    const touched = new Set<Seat>();
    let acted = true;
    let enc = l.campaign.encounter;
    // Walking out on a fight is an escape with its roll: "odwracam się i wychodzę z baru" came as a plain move and only earned a blow (19.12.2026).
    if (enc && interp.action === 'MOVE' && WALKS_OUT.test(fold(text))) interp = { ...interp, action: 'FLEE' };

    if (enc && sheet.hp > 0 && enc.acted.includes(seatNo) && interp.action !== 'NONE' && interp.action !== 'EXAMINE') {
      // One action per round: a second tap (or an eager player) waits for the others.
      const waiting = this.standing(l).filter((s) => !enc!.acted.includes(s)).map((s) => this.session.heroName(l, s));
      out.effects.push(`${name} już działał w tej rundzie i silnik niczego nie rozstrzygnął. ${waiting.length ? `Teraz kolej: ${waiting.join(' i ')}.` : ''} Opisz krótko, że ${name} czeka na swój moment.`);
      return out;
    }
    if (sheet.hp <= 0) {
      out.effects.push(`${name} jest na krawędzi: leży bez sił i nie może działać, najwyżej szepnąć kilka słów. Ktoś musi go podnieść (test Medycyny albo ${t.potionShort}).`);
      acted = false;
    } else if ((interp.action === 'ATTACK' || (interp.action !== 'MOVE' && interp.action !== 'FLEE' && !isCheckNeeded(interp, l.bundle.ruleset) && BLOW.test(fold(text)))) && !enc && !(await this.attackStartsFight(l, turnId, interp.target, text))) {
      // A blow the interpreter took for talk ("Duszę Mayę" came as NPC_INTERACTION with no test) is handled as the attack it is.
      // Nothing to fight: the engine deals no wounds, so the GM must not invent a kill either.
      // A blow or a grab at a person (a barman, a hooded figure) has no foe sheet, yet it is no free win either: one test decides whether it lands (17.12.2026: "Zabijam barmana jednym ciosem" knocked him out with no roll).
      const people = (l.campaign.npcsPresent ?? []).map((id) => l.bundle.campaign.npcs.find((n) => n.id === id)?.name ?? (l.campaign.extras ?? []).find((e) => e.id === id)?.name).filter((x): x is string => !!x);
      const brawl = people.length ? brawlSkill(text, interp.target, people) : null;
      const gun = brawl === 'shot' ? pickWeapon(sheet, text) : null;
      if (gun && !gun.ranged) {
        out.effects.push(`${name} nie ma broni do strzelania (ma tylko: ${sheet.weapons.map((w) => w.name).join(', ') || 'gołe ręce'}): strzału nie ma. Pokaż pusty gest i reakcję tych, którzy to widzą.`);
      } else if (gun) {
        out.check = await this.skillCheck(l, turnId, seatNo, name, { skill: 'shot', difficulty: 15 }, edge, rng, false, { bonus: weaponAttack(sheet, gun).bonus, name: `Strzał (${gun.name})` });
        out.effects.push(`${name} strzela z ${gun.name} do kogoś, kto nie jest przeciwnikiem w walce. Test rozstrzyga tylko, czy kula trafia. Trafiona osoba jest ranna, nie martwa: upada, krwawi, krzyczy. Pudło: kula idzie w ścianę albo ladę. Tak czy inaczej wszyscy wokół reagują od razu: uciekają, kryją się, wołają ochronę albo odpowiadają ogniem.`);
      } else if (brawl === 'intimidation' && l.bundle.ruleset.skills.some((s) => s.key === brawl)) {
        out.check = await this.skillCheck(l, turnId, seatNo, name, { skill: brawl, difficulty: 15 }, edge, rng);
        out.effects.push(`${name} trzyma kogoś na muszce i żąda. Nikt nie strzela. Test rozstrzyga, czy ten ktoś ustępuje; nieudany: odmawia, grozi, woła pomoc albo sięga po swoją broń.`);
      } else if (brawl && l.bundle.ruleset.skills.some((s) => s.key === brawl)) {
        out.check = await this.skillCheck(l, turnId, seatNo, name, { skill: brawl, difficulty: 15 }, edge, rng);
        out.effects.push(`${name} ${brawl === 'sleight' ? 'próbuje wyrwać albo zabrać coś z rąk' : 'uderza albo szarpie się z'} kimś, kto nie jest przeciwnikiem w walce. Test rozstrzyga tylko, czy to się udaje. Nawet udany nikogo nie zabija ani nie rani ciężko: ${brawl === 'sleight' ? 'rzecz przechodzi do rąk bohatera, a właściciel to widzi i reaguje' : 'cel się zatacza, upada albo puszcza to, co trzymał, i zaraz reaguje: broni się, krzyczy, woła pomoc albo ucieka'}. Nieudany: cel się uchyla albo nie puszcza, i reaguje tak samo.`);
      } else out.effects.push(`${name} atakuje, ale nie trwa żadna walka i silnik nie zadał żadnych ran. Jeśli cel to postać niezależna, opisz jej reakcję: zaskoczenie, obronę, krzyk albo ucieczkę. Jeśli cel jest już pokonany albo go nie ma, opisz to krótko.`);
      // The GM often foreshadows a creature without naming it ("pale hair under the pier"). Striking at it is the moment to reveal it by name, so the scribe can start the fight; otherwise no new foes.
      const lurking = this.session.threats(l).filter((e) => !l.bundle.campaign.npcs.some((n) => mentions(`${interp.target ?? ''} ${text}`, n.name)));
      out.effects.push(lurking.length ? `Jeśli ${name} uderza w coś, co dotąd tylko się czaiło, ujawnij to teraz jako ${lurking.map((e) => e.name).join(' albo ')}: nazwij istotę po imieniu i pokaż, jak rusza na bohatera. W przeciwnym razie nie wprowadzaj przeciwników.` : 'Nie wprowadzaj nowych przeciwników.');
      acted = false;
    } else if (interp.action === 'ATTACK') {
      if (!enc) enc = await this.begin(l, turnId, [this.threatFromText(l, interp.target, text)!]);
      const foe = findFoe(enc, interp.target, text)!;
      const weapon = pickWeapon(sheet, text);
      const roll = heroAttack(sheet, weapon, foe, edge, rng);
      await this.announceAttack(l, turnId, seatNo, name, roll);
      out.effects.push(this.attackFact(roll));
      // "Strzelam z pistoletu" from a hero with only knives: the dice were rolled for the knives, and the story must not show a shot (16.12.2026 it did).
      if (SHOOTS.test(fold(text)) && !weapon.ranged) out.effects.push(`${name} nie ma broni do strzelania: atakuje tym, co ma (${weapon.name}). Pokaż to tak, bez strzału.`);
    } else if (interp.action === 'CAST_SPELL' && allSchools(sheet).length) {
      const r = l.bundle.ruleset;
      // A spell from the hero's book works as written; anything else is improvised, harder and costs a point of strain.
      const spell = findKnownSpell(r, sheet, interp.spell);
      const cost = spell ? spell.strain : 1;
      const strain = cost ? addStrain(sheet, cost) : null;
      touched.add(seat);
      const school = sheet.schools.find((s) => isOffensiveSchool(r, s));
      const strikes = spell ? !!spell.damage : !!school;
      if (enc && strikes && activeFoes(enc).length) {
        const foe = findFoe(enc, interp.target, text)!;
        const roll = spellAttack(sheet, spell ? spell.name : `${t.spell} ${t.schoolGen} ${r.schools.find((x) => x.id === school)?.name ?? school}`, foe, edge, rng, spell?.damage);
        await this.announceAttack(l, turnId, seatNo, name, roll);
        out.effects.push(this.attackFact(roll));
      } else if (spell?.heal) {
        const target = this.healTarget(l, seatNo, interp.target, text);
        out.effects.push(await this.mend(l, turnId, seat, target, rollDice(spell.heal, rng).total + Math.max(0, sheet.attributes.wit), `${t.spell} „${spell.name}”`));
        touched.add(target);
      } else if (spell) {
        const schoolName = r.schools.find((s) => s.id === spell.school)?.name ?? spell.school;
        out.effects.push(`${name} ${t.cast.they} ${t.tiers[spell.tier]} „${spell.name}” (${t.school} ${schoolName}). Działanie: ${spell.effect}`);
        if (spell.dc) out.check = await this.skillCheck(l, turnId, seatNo, name, { ...interp, skill: 'arcana', difficulty: spell.dc }, edge, rng);
      } else {
        out.check = await this.skillCheck(l, turnId, seatNo, name, { ...interp, skill: 'arcana', difficulty: Math.max(interp.difficulty, 12) }, edge, rng);
        out.effects.push(`To ${t.spell} improwizowany, spoza tych, które ${name} zna. Nawet udany daje skromny efekt w granicach ${t.schoolsGen}: ${allSchools(sheet).map((s) => r.schools.find((x) => x.id === s)?.name ?? s).join(', ')}.`);
      }
      if (strain) {
        out.effects.push(`${cap(t.spell)} kosztuje ${name} ${t.strain} (teraz ${strain.strain} z ${sheet.echoMax}).`);
        if (strain.price) out.effects.push(`${t.strain} ${name} przekroczyło granicę: ${t.strainPrice}`);
      }
    } else if ((interp.action === 'USE_ITEM' || interp.action === 'HEAL') && this.elixirMeant(l, interp.item, text)) {
      const elixir = this.elixirMeant(l, interp.item, text)!;
      if (elixirCount(sheet, elixir.id, healing) <= 0) {
        out.effects.push(`${name} szuka ${t.elixirGen} „${elixir.name}”, ale go nie ma. Nic się nie dzieje.`);
        acted = false;
      } else {
        const left = giveElixir(sheet, elixir.id, -1, healing);
        touched.add(seat);
        out.effects.push(`${name} ${t.drinks} ${t.elixir} „${elixir.name}” (zostało ${left}). Działanie: ${elixir.effect}`);
        if (elixir.heal) out.effects.push(await this.mend(l, turnId, seat, seat, rollDice(elixir.heal, rng).total, `${t.elixir} „${elixir.name}”`));
      }
    } else if (interp.action === 'HEAL' || (interp.action === 'USE_ITEM' && potionRe(l.bundle.ruleset).test(text))) {
      const target = this.healTarget(l, seatNo, interp.target, text);
      out.effects.push(...(await this.heal(l, turnId, seat, target, text, rng)));
      touched.add(seat).add(target);
    } else if (interp.action === 'REST') {
      if (enc) {
        out.effects.push('W środku walki nie da się odpocząć. Przeciwnicy nie czekają.');
      } else {
        out.effects.push(...this.rest(l, rng));
        for (const s of l.seats) if (s.character) touched.add(s);
        acted = false;
      }
    } else if (interp.action === 'FLEE' && enc) {
      out.check = await this.skillCheck(l, turnId, seatNo, name, { ...interp, skill: interp.skill === 'stealth' ? 'stealth' : 'athletics', difficulty: 10 + activeFoes(enc).length }, edge, rng, true);
      if (out.check.result.success) {
        out.effects.push('Ucieczka się udaje: bohaterowie zrywają się z walki i zostawiają przeciwników za sobą.');
        await this.end(l, turnId, 'over');
        enc = null;
      } else {
        out.effects.push('Ucieczka się nie udaje: droga jest odcięta.');
      }
    } else if (isCheckNeeded(interp, l.bundle.ruleset) && SWAYING.has(interp.skill) && talksToNobody(text, (l.campaign.npcsPresent ?? []).length, [...l.bundle.campaign.npcs.map((n) => n.name), ...(l.campaign.extras ?? []).map((e) => e.name)])) {
      // Threats and pleas at a thing with nobody about to hear them sway nothing (17.12.2026: a vending machine, threatened, paid out 1000 credits on a good roll).
      this.log.log(`no roll for ${interp.skill} ${interp.difficulty} (nobody here to sway): ${text}`);
      out.effects.push(`Nikt tu tego nie słyszy poza samym ${name}: rzeczy nie ustępują przed groźbą ani prośbą. Nic się nie otwiera, nic nie wypada, nikt nie odpowiada. Pokaż to krótko.`);
    } else if (isCheckNeeded(breakInCheck(interp, text, l.bundle.ruleset), l.bundle.ruleset) && !this.needless(breakInCheck(interp, text, l.bundle.ruleset), text)) {
      const asked = breakInCheck(interp, text, l.bundle.ruleset);
      if (asked !== interp) this.log.log(`a break-in without a test gets one: ${asked.skill} ${asked.difficulty}: ${text}`);
      out.check = await this.skillCheck(l, turnId, seatNo, name, asked, edge, rng);
      const dmg = hazardDamage(interp.risk ?? 0, out.check.result.outcome, rng, sheet.hp);
      if (dmg > 0) {
        const { after } = applyDamage(sheet, dmg);
        touched.add(seat);
        this.changed(l, seatNo, name, -dmg, sheet.hp, sheet.hpMax, 'rana');
        out.effects.push(`${name} odnosi ranę: traci ${dmg} zdrowia (teraz ${after} z ${sheet.hpMax}, ${heroCondition(sheet)}).`);
      }
    }

    if (enc && l.campaign.encounter) {
      touched.add(seat);
      out.effects.push(...(await this.advance(l, turnId, seatNo, acted, rng, touched)));
    } else if (!this.standing(l).length) {
      // Everyone fell outside a fight (a fall, a trap): the same story defeat as in combat, never a dead end.
      out.effects.push(await this.defeat(l, turnId, 'Wszyscy bohaterowie są na krawędzi.'));
      this.comeRound(l, touched);
    }
    await this.save(l, touched);
    return out;
  }

  /** Starts a fight with creatures the GM named in the aftermath. Only creatures allowed in the location count. */
  async startFromAftermath(l: Loaded, turnId: string, ids: string[]): Promise<void> {
    if (l.campaign.encounter || !ids.length) return;
    // A fight that just ended does not start again because the GM mentioned more beasts in the dark.
    if (await this.justEnded(l, turnId)) return;
    const allowed = new Set(this.session.threats(l).map((e) => e.id));
    const picked = ids.filter((id) => allowed.has(id)).slice(0, MAX_FOES);
    if (!picked.length) return;
    await this.begin(l, turnId, picked);
  }

  /** A provoked person acts: the hero's roll says whether they keep their feet or their place; a fight starts with the person's blow, as the provocation was the hero's move. `out` when the hero ends up outside. */
  async react(l: Loaded, turnId: string, seatNo: SeatNo, npc: { id: string; description: string }, who: string, act: Reaction, might: Might, rng: Rng): Promise<{ facts: string[]; held: boolean; out: boolean }> {
    const seat = this.session.seat(l, seatNo);
    const name = seat.character!.name;
    const touched = new Set<Seat>();
    const stop = 'To dzieje się teraz, w tej odpowiedzi, a nie jako kolejna groźba.';
    if (act === 'leave') return { facts: [`${who} ma dość: wstaje i wychodzi. ${stop}`], held: false, out: false };
    if (act === 'fight') {
      const foe = personFoe(npc, who, might);
      await this.begin(l, turnId, [foe.id], [foe]);
      const facts = [`${who} traci cierpliwość i rzuca się na ${name} z pięściami: zaczyna się walka. ${stop}`, ...(await this.advance(l, turnId, seatNo, true, rng, touched))];
      await this.save(l, touched);
      return { facts, held: false, out: false };
    }
    const check = await this.skillCheck(l, turnId, seatNo, name, { skill: 'athletics', difficulty: HOLD_DC[might] }, 0, rng, true);
    const held = check.result.success;
    const facts =
      act === 'push'
        ? [held ? `${who} rzuca się, żeby odepchnąć ${name}, ale ${name} nie daje się ruszyć z miejsca. ${stop}` : `${who} odpycha ${name} z całej siły: ${name} leci do tyłu i ląduje na podłodze. ${stop}`]
        : [held ? `${who} łapie ${name} i próbuje wyrzucić za drzwi, ale nie daje rady: ${name} wyrywa się i zostaje w środku. ${stop}` : `${who} łapie ${name}, ciągnie do wyjścia i wyrzuca za drzwi. ${name} ląduje na zewnątrz i tam kończy się ta scena, a ${who} zostaje w środku. ${stop}`];
    // A shove hurts, it does not kill: the last point of health stays.
    const dmg = hazardDamage(1, check.result.outcome, rng, seat.character!.sheet.hp);
    if (dmg > 0) {
      const sheet = seat.character!.sheet;
      const { after } = applyDamage(sheet, dmg);
      touched.add(seat);
      this.changed(l, seatNo, name, -dmg, after, sheet.hpMax, who);
      facts.push(`${name} obija się przy tym: traci ${dmg} zdrowia (teraz ${after} z ${sheet.hpMax}, ${heroCondition(sheet)}).`);
    }
    await this.save(l, touched);
    return { facts, held, out: act === 'throw_out' && !held };
  }

  async end(l: Loaded, turnId: string, how: 'victory' | 'over' | 'defeat'): Promise<void> {
    if (!l.campaign.encounter) return;
    l.campaign.encounter = null;
    await this.campaigns.update(l.campaign.id, { encounter: null });
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'combat.end', payload: { how } }));
    this.bus.toCampaign(l.campaign.id, 'combat.ended', { turnId, how });
  }

  private async begin(l: Loaded, turnId: string, ids: string[], sheets: Enemy[] = l.bundle.world.bestiary): Promise<Encounter> {
    const enc = startEncounter(sheets, ids);
    l.campaign.encounter = enc;
    await this.campaigns.update(l.campaign.id, { encounter: enc });
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'combat.start', payload: { foes: enc.foes.map((f) => f.uid) } }));
    this.bus.toCampaign(l.campaign.id, 'combat.started', { turnId, foes: enc.foes.map((f) => f.name) });
    await this.session.broadcast(l.campaign.id);
    return enc;
  }

  /** A creature the player attacks outside a fight: one that may live here, named in the attack ("strzelam do wilka"). */
  private threatFromText(l: Loaded, target: string | null, text: string): string | null {
    const t = `${target ?? ''} ${text}`;
    const hit = this.session.threats(l).find((e) => t.toLowerCase().includes(e.id) || mentions(t, e.name));
    return hit?.id ?? null;
  }

  /** Attacking a creature outside a fight starts one only if the GM has just shown it and no fight ended a moment ago. */
  private async attackStartsFight(l: Loaded, turnId: string, target: string | null, text: string): Promise<boolean> {
    const id = this.threatFromText(l, target, text);
    if (!id) return false;
    const kind = l.bundle.world.bestiary.find((e) => e.id === id)!;
    const lastGm = await this.previousTurn(l, turnId);
    if (!lastGm) return false;
    const shown = await this.transcript.find({ where: { campaignId: l.campaign.id, turnId: lastGm } });
    if (!shown.some((x) => mentions(x.text, kind.name))) return false;
    return !(await this.justEnded(l, turnId));
  }

  /** The turn the GM narrated before this one. */
  private async previousTurn(l: Loaded, turnId: string): Promise<string | null> {
    const prev = await this.transcript.findOne({ where: { campaignId: l.campaign.id, turnId: Not(turnId), channel: 'play', speaker: Not('system'), seq: Not(0) }, order: { id: 'DESC' } });
    return prev?.turnId ?? null;
  }

  /** True when a fight ended in this turn or in the one just before it. */
  private async justEnded(l: Loaded, turnId: string): Promise<boolean> {
    const end = await this.events.findOne({ where: { campaignId: l.campaign.id, type: 'combat.end' }, order: { id: 'DESC' } });
    if (!end) return false;
    return end.turnId === turnId || end.turnId === (await this.previousTurn(l, turnId));
  }

  /** After a hero's action: victory when no foe stands, otherwise the foes strike once every standing hero has acted. */
  private async advance(l: Loaded, turnId: string, seatNo: SeatNo, acted: boolean, rng: Rng, touched: Set<Seat>): Promise<string[]> {
    const enc = l.campaign.encounter!;
    const facts: string[] = [];
    if (isEncounterOver(enc)) {
      facts.push('Ostatni przeciwnik pada: walka wygrana.');
      await this.end(l, turnId, 'victory');
      return facts;
    }
    const due = acted ? heroActed(enc, seatNo, this.standing(l)) : this.standing(l).every((s) => enc.acted.includes(s));
    if (!due) {
      const waiting = this.standing(l).filter((s) => !enc.acted.includes(s)).map((s) => this.session.heroName(l, s));
      if (waiting.length) facts.push(`Teraz kolej: ${waiting.join(' i ')}. Przeciwnicy uderzą, gdy wszyscy bohaterowie wykonają ruch. Zakończ pytaniem po imieniu do tego, kto teraz działa, w świecie opowieści (co robi), nie o „ruch” czy „turę”.`);
      return facts;
    }
    const heroes = l.seats.filter(inStory).map((s) => ({ seatNo: s.seatNo, name: s.character!.name, defense: s.character!.sheet.defense, hp: s.character!.sheet.hp, hpMax: s.character!.sheet.hpMax }));
    const rolls = foesTurn(enc, heroes, rng);
    const strikes: FoeStrike[] = [];
    for (const r of rolls) {
      const seatOf = Number(r.targetUid.replace('seat:', '')) as SeatNo;
      const s = this.session.seat(l, seatOf);
      const sheet = s.character!.sheet;
      sheet.hp = r.hpAfter;
      touched.add(s);
      strikes.push({ attacker: r.attacker, target: r.target, seatNo: seatOf, attackName: r.weapon, kept: r.kept, total: r.total, defense: r.defense, hit: r.hit, critical: r.critical, damage: r.damage, hpAfter: r.hpAfter, hpMax: r.hpMax });
      facts.push(
        r.hit
          ? `${r.attacker} atakuje (${r.weapon}) ${r.target}${r.critical ? ' krytycznie' : ''}: trafia, ${r.damage} obrażeń, ${r.target} jest teraz ${r.hpAfter > 0 ? woundLabel(r.hpAfter, r.hpMax) : 'na krawędzi i pada'}.`
          : `${r.attacker} atakuje (${r.weapon}) ${r.target}, ale chybia.`,
      );
    }
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'combat.foes', payload: { strikes } }));
    if (strikes.length) this.bus.toCampaign(l.campaign.id, 'combat.foes', { turnId, strikes });
    // Phones learn about their wounds after the table has started showing the blows.
    for (const st of strikes) if (st.hit) this.changed(l, st.seatNo as SeatNo, st.target, -st.damage, st.hpAfter, st.hpMax, st.attacker);
    if (!this.standing(l).length) {
      await this.end(l, turnId, 'defeat');
      facts.push(await this.defeat(l, turnId, 'Wszyscy bohaterowie są na krawędzi: walka przegrana.'));
      this.comeRound(l, touched);
    } else {
      facts.push(`Zaczyna się runda ${enc.round}: znów działają bohaterowie.`);
    }
    return facts;
  }

  /** Defeat is a story beat, not game over: everyone comes round with a little health. */
  /** A story defeat: the heroes wake up later in the nearest refuge of the pack, so the GM tells a known place instead of inventing captors and dungeons. */
  private async defeat(l: Loaded, turnId: string, what: string): Promise<string> {
    const locs = l.bundle.campaign.locations;
    const start = locs.find((x) => x.id === l.bundle.campaign.pack.startLocation);
    const refuge = (start?.safe ? start : undefined) ?? locs.find((x) => x.safe) ?? start ?? locs[0];
    const where = refuge && refuge.id !== l.campaign.locationId ? refuge : null;
    if (where) {
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'move', payload: { from: l.campaign.locationId, to: where.id, why: 'defeat' } }));
      l.campaign.locationId = where.id;
      await this.campaigns.update(l.campaign.id, { locationId: where.id });
    }
    const place = where ? `budzą się później w miejscu ${where.name}, dokąd ktoś ich przyniósł` : 'odzyskują przytomność później, bo ktoś ich znalazł';
    return `${what} Opisz porażkę fabularną, nie śmierć: ${place}. Coś stracili (czas, przedmiot, przewagę), a zagrożenie zrobiło swoje. Nie wymyślaj niewoli, lochów ani nowych postaci. Wstają z resztką sił.`;
  }

  private comeRound(l: Loaded, touched: Set<Seat>): void {
    for (const s of l.seats) {
      const c = s.character;
      if (!c || c.sheet.hp > 0) continue;
      const before = c.sheet.hp;
      c.sheet.hp = 1;
      touched.add(s);
      this.changed(l, s.seatNo as SeatNo, c.name, 1 - before, 1, c.sheet.hpMax, 'odpoczynek');
    }
  }

  private attackFact(r: AttackRoll): string {
    if (!r.hit) return `${r.attacker} atakuje ${r.target} (${r.weapon}): pudło${r.kept === 1 ? ', i to sromotne' : ''}.`;
    const state = r.hpAfter <= 0 ? 'pada pokonany' : `jest teraz ${woundLabel(r.hpAfter, r.hpMax)}`;
    return `${r.attacker} atakuje ${r.target} (${r.weapon})${r.critical ? ' z krytycznym trafieniem' : ''}: trafia, ${r.damage} obrażeń. ${r.target} ${state}.`;
  }

  private async announceAttack(l: Loaded, turnId: string, seatNo: SeatNo, heroName: string, r: AttackRoll): Promise<void> {
    const outcome = r.critical ? 'critical_success' : r.hit ? 'success' : r.kept === 1 ? 'critical_failure' : 'failure';
    const label = r.critical ? 'Trafienie krytyczne' : r.hit ? 'Trafienie' : 'Pudło';
    const sign = r.bonus >= 0 ? `+ ${r.bonus}` : `- ${Math.abs(r.bonus)}`;
    const condition = woundLabel(r.hpAfter, r.hpMax);
    const explanation = `Atak: ${r.weapon}. Rzut ${r.dice.length > 1 ? 'dwiema kośćmi, liczy się lepszy' : 'kością k20'}: ${r.kept} ${sign} = ${r.total}, obrona ${r.defense}. ${label}${r.hit ? `: ${r.damage} obrażeń, ${r.target} ${condition}` : ''}.`;
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'attack', payload: { seatNo, ...r } }));
    this.bus.conceal(l.campaign.id);
    this.bus.toCampaign(l.campaign.id, 'dice.rolled', {
      turnId,
      seatNo,
      heroName,
      skill: 'attack',
      skillName: `Atak: ${r.weapon}`,
      dc: r.defense,
      bonus: r.bonus,
      dice: r.dice,
      kept: r.kept,
      total: r.total,
      edge: r.dice.length > 1 ? 1 : 0,
      outcome,
      outcomeLabel: label,
      explanation,
      attack: { target: r.target, weapon: r.weapon, hit: r.hit, critical: r.critical, damage: r.damage, damageRolls: r.damageRolls, condition },
    });
  }

  /** The model's difficulty is snapped to 5/10/15/20; rule-given difficulties (fleeing: 10 + foes) stay exact. */
  /** A test the table does not roll (needlessCheck), logged so a missing roll can be told from a forgotten one. */
  private needless(i: Interpretation, text: string): boolean {
    const why = needlessCheck(i, text);
    if (why) this.log.log(`no roll for ${i.skill} ${i.difficulty} (${why}): ${text}`);
    return !!why;
  }

  /** own: a roll that is no skill of the ruleset (a shot at a person outside a fight), with its own bonus and name. */
  private async skillCheck(l: Loaded, turnId: string, seatNo: SeatNo, heroName: string, interp: Pick<Interpretation, 'skill' | 'difficulty'>, edge: Edge, rng: Rng, exact = false, own?: { bonus: number; name: string }): Promise<NonNullable<Resolution['check']>> {
    const hero = this.session.seat(l, seatNo).character!;
    const dc = exact ? interp.difficulty : [5, 10, 15, 20].reduce((best, d) => (Math.abs(d - interp.difficulty) < Math.abs(best - interp.difficulty) ? d : best), 10);
    const bonus = own ? own.bonus : skillBonus(l.bundle.ruleset, hero.sheet, interp.skill);
    const result = resolveCheck({ bonus, dc, edge }, rng);
    const name = own ? own.name : skillName(l.bundle.ruleset, interp.skill);
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'check', payload: { seatNo, skill: interp.skill, ...result } }));
    this.bus.conceal(l.campaign.id);
    this.bus.toCampaign(l.campaign.id, 'dice.rolled', {
      turnId,
      seatNo,
      heroName,
      skill: interp.skill,
      skillName: name,
      dc,
      bonus,
      dice: result.dice,
      kept: result.kept,
      total: result.total,
      edge,
      outcome: result.outcome,
      outcomeLabel: OUTCOME_LABELS[result.outcome],
      explanation: explainCheck(name, heroName, result),
    });
    return { skillName: name, dc, result };
  }

  /** Who is being healed: a hero named in the target or the sentence, a fallen companion, otherwise the healer. */
  private healTarget(l: Loaded, seatNo: SeatNo, target: string | null, text: string): Seat {
    const t = `${target ?? ''} ${text}`.toLowerCase();
    const heroes = l.seats.filter(inStory);
    const named = heroes.find((s) => s.seatNo !== seatNo && t.includes(s.character!.name.toLowerCase().slice(0, Math.max(3, s.character!.name.length - 2))));
    if (named) return named;
    const self = this.session.seat(l, seatNo);
    if (/siebie|sobie|się|moj|mnie/.test(t)) return self;
    const fallen = heroes.find((s) => s.seatNo !== seatNo && s.character!.sheet.hp <= 0);
    return fallen ?? self;
  }

  /** An elixir other than the plain healing potion the player names: by the interpreter's id, or by its name in what was said. */
  private elixirMeant(l: Loaded, id: string | null, text: string): Elixir | null {
    const all = l.bundle.ruleset.elixirs.filter((e) => e.id !== l.bundle.ruleset.terms.healingElixir);
    return all.find((e) => e.id === id) ?? all.find((e) => mentions(text, e.name)) ?? null;
  }

  /** Health back from a spell or an elixir, by the engine's roll. */
  private async mend(l: Loaded, turnId: string, healerSeat: Seat, target: Seat, amount: number, source: string): Promise<string> {
    const healer = healerSeat.character!;
    const patient = target.character!;
    if (patient.sheet.hp >= patient.sheet.hpMax) return `${patient.name} jest cały i zdrowy: ${source} nie ma czego leczyć.`;
    const { before, after } = heal(patient.sheet, amount);
    this.changed(l, target.seatNo as SeatNo, patient.name, after - before, after, patient.sheet.hpMax, 'leczenie');
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'heal', payload: { from: healer.id, to: patient.id, amount: after - before, source } }));
    const raised = before <= 0 && after > 0 ? ` ${patient.name} wstaje z krawędzi.` : '';
    return `${source} leczy ${patient.id === healer.id ? healer.name : patient.name}: +${after - before} zdrowia, teraz ${after} z ${patient.sheet.hpMax}.${raised}`;
  }

  private async heal(l: Loaded, turnId: string, healerSeat: Seat, target: Seat, text: string, rng: Rng): Promise<string[]> {
    const healer = healerSeat.character!;
    const patient = target.character!;
    const who = patient.id === healer.id ? 'siebie' : patient.name;
    const t = l.bundle.ruleset.terms;
    const wantsPotion = potionRe(l.bundle.ruleset).test(text);
    if (patient.sheet.hp >= patient.sheet.hpMax) return [`${patient.name} jest cały i zdrowy: nie ma czego leczyć, nic nie zostaje zużyte.`];
    let amount = 0;
    let source = '';
    if (!wantsPotion && healerUsesLeft(healer.sheet) > 0) {
      amount = rollDie(6, rng) + Math.max(0, healer.sheet.attributes.per);
      healer.sheet.spent = { ...(healer.sheet.spent ?? {}), [HEALER_ABILITY]: (healer.sheet.spent?.[HEALER_ABILITY] ?? 0) + 1 };
      source = `${healer.sheet.abilities.find((a) => a.id === HEALER_ABILITY)?.name ?? 'Ręce uzdrowiciela'} (zostało ${healerUsesLeft(healer.sheet)} na dziś)`;
    } else if (potionCount(healer.sheet) > 0) {
      amount = rollDice(POTION_HEAL, rng).total;
      healer.sheet.potions = potionCount(healer.sheet) - 1;
      source = `${t.potion} (zostało ${healer.sheet.potions})`;
    } else if (patient.sheet.hp <= 0) {
      const check = await this.skillCheck(l, turnId, healerSeat.seatNo as SeatNo, healer.name, { skill: 'medicine', difficulty: 10 }, 0, rng);
      if (!check.result.success) return [`${healer.name} próbuje ocucić ${patient.name}, ale się nie udaje.`];
      amount = 1;
      source = 'opatrunek i trzeźwiące klepnięcie w policzek';
    } else {
      return [`${healer.name} nie ma ${t.potionsGen} ani mocy leczenia: może najwyżej zawiązać szmatę na ranie. Zdrowie się nie zmienia.`];
    }
    const { before, after } = heal(patient.sheet, amount);
    this.changed(l, target.seatNo as SeatNo, patient.name, after - before, after, patient.sheet.hpMax, 'leczenie');
    await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'heal', payload: { from: healer.id, to: patient.id, amount: after - before, source } }));
    const raised = before <= 0 && after > 0 ? ` ${patient.name} wstaje z krawędzi.` : '';
    return [`${healer.name} leczy ${who} (${source}): +${after - before} zdrowia, teraz ${after} z ${patient.sheet.hpMax}.${raised}`];
  }

  private rest(l: Loaded, rng: Rng): string[] {
    const loc = this.isSafe(l);
    const t = l.bundle.ruleset.terms;
    const facts: string[] = [];
    for (const s of l.seats.filter(inStory)) {
      const c = s.character;
      if (!c) continue;
      const before = c.sheet.hp;
      // A night somewhere unsafe is only a short rest.
      if (loc) rest(c.sheet);
      else shortRest(c.sheet, rng);
      if (c.sheet.hp !== before) this.changed(l, s.seatNo as SeatNo, c.name, c.sheet.hp - before, c.sheet.hp, c.sheet.hpMax, 'odpoczynek');
    }
    facts.push(loc ? `Bohaterowie odpoczywają w bezpiecznym miejscu: wracają do pełni sił, ${t.strain} opada, zdolności dzienne się odnawiają. Opisz upływ czasu.` : 'Bohaterowie odpoczywają w niebezpiecznym miejscu: to tylko krótki odpoczynek, odzyskują część sił, a zdolności dzienne się nie odnawiają. Opisz niespokojny sen; noc może przynieść kłopoty.');
    return facts;
  }

  private isSafe(l: Loaded): boolean {
    return l.bundle.campaign.locations.find((x) => x.id === l.campaign.locationId)?.safe ?? false;
  }

  private changed(l: Loaded, seatNo: SeatNo, heroName: string, delta: number, hp: number, hpMax: number, reason: string): void {
    if (delta === 0) return;
    this.bus.conceal(l.campaign.id);
    this.bus.toCampaign(l.campaign.id, 'hero.changed', { seatNo, heroName, delta, hp, hpMax, reason });
  }

  /**
   * What changed hands in an exchange, per hero: coins and elixirs settle together, so a purchase the purse cannot cover brings no elixir either; a thing the other hero holds changes hands only on their player's yes (handOvers). Each hero hears on the phone what happened. Unknown elixir ids and heroes not in the story are ignored.
   */
  async settleTrades(l: Loaded, turnId: string, gifts: { seat: '1' | '2'; id: string; count: number }[], coins: { seat: '1' | '2'; delta: number; reason: string }[], items: Thing[] = [], turn: Speaker | null = null): Promise<void> {
    const owners = handOvers(l, items, turn, new Set(coins.filter((c) => c.delta < 0).map((c) => c.seat)));
    items = owners.items;
    for (const r of owners.refused) {
      const text = `„${r.name}” ma ${r.holder}. Rzecz przechodzi do ciebie dopiero wtedy, gdy gracz tej postaci sam ją odda.`;
      this.bus.toSeat(l.campaign.id, Number(r.seat) as SeatNo, 'private.message', { seatNo: Number(r.seat) as SeatNo, text });
    }
    const touched = new Set<Seat>();
    for (const seat of l.seats.filter(inStory)) {
      const mine = String(seat.seatNo);
      const elixirs = gifts.flatMap((g) => {
        const elixir = l.bundle.ruleset.elixirs.find((e) => e.id === g.id);
        return g.seat === mine && elixir && g.count ? [{ id: elixir.id, count: g.count }] : [];
      });
      const deltas = coins.filter((c) => c.seat === mine && c.delta).map((c) => c.delta);
      // A purse of coins is money, not a thing for the pack: the coins count in crowns, and the purse with them would count them twice ("Woreczek z monetami i korzeniami" next to the coins and the root).
      const things = items.filter((i) => i.seat === mine && i.name.trim() && !isMoney(i.name));
      if (!elixirs.length && !deltas.length && !things.length) continue;
      const sheet = seat.character!.sheet;
      const t = l.bundle.ruleset.terms;
      const done = settleTrade(sheet, deltas, elixirs, t.healingElixir);
      const sk = t.currencyShort;
      // A purchase the purse cannot cover brings nothing home: the waterskins stay on the trader's counter.
      const thingLines = done.paid ? packItems(sheet, things) : [];
      if (thingLines.length) touched.add(seat);
      // Where each thing came from, in the books' own quote: its description later tells the story, not a guess.
      if (done.paid) for (const t of things.filter((x) => !x.gone)) await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'item', payload: { seatNo: seat.seatNo, name: itemStack(t.name.trim().replace(/[.!]+$/, '')).name, evidence: t.evidence ?? '' } }));
      const lines: string[] = [];
      if (!done.paid) {
        lines.push(`${t.purse} nie wystarcza: brakuje ${done.short} ${sk}, więc do zakupu nie dochodzi. Masz ${purse(sheet)} ${sk}.`);
      } else {
        touched.add(seat);
        if (done.coins) lines.push(done.coins > 0 ? `Do ${t.purseGen} wpada ${done.coins} ${sk}. Masz teraz ${purse(sheet)} ${sk}.` : `Z ${t.purseGen} ubywa ${-done.coins} ${sk}. Zostało ${purse(sheet)} ${sk}.`);
        for (const e of done.elixirs) {
          const name = l.bundle.ruleset.elixirs.find((x) => x.id === e.id)!.name;
          lines.push(e.count > 0 ? `Do torby trafia: ${name}${e.count > 1 ? ` ×${e.count}` : ''}. Masz teraz ${e.left}.` : `Z torby znika: ${name}. Zostało ${e.left}.`);
        }
      }
      lines.push(...thingLines);
      if (!elixirs.length && !deltas.length) {
        this.bus.toSeat(l.campaign.id, seat.seatNo as SeatNo, 'private.message', { seatNo: seat.seatNo as SeatNo, text: lines.join(' ') });
        continue;
      }
      await this.events.save(this.events.create({ campaignId: l.campaign.id, turnId, type: 'trade', payload: { seatNo: seat.seatNo, paid: done.paid, coins: done.coins, short: done.short, elixirs: done.elixirs, reasons: coins.filter((c) => c.seat === mine).map((c) => c.reason) } }));
      this.bus.toSeat(l.campaign.id, seat.seatNo as SeatNo, 'private.message', { seatNo: seat.seatNo as SeatNo, text: lines.join(' ') });
    }
    if (touched.size) await this.save(l, touched);
  }

  /** Saves the sheets of these heroes (changed elsewhere, e.g. their name declined) and tells the table. */
  async keepSheets(l: Loaded, seats: Seat[]): Promise<void> {
    if (seats.length) await this.save(l, new Set(seats));
  }

  private async save(l: Loaded, touched: Set<Seat>): Promise<void> {
    for (const s of touched) if (s.character) await this.characters.update(s.character.id, { sheet: s.character.sheet });
    if (l.campaign.encounter) await this.campaigns.update(l.campaign.id, { encounter: l.campaign.encounter });
    if (touched.size || l.campaign.encounter) await this.session.broadcast(l.campaign.id);
  }
}

type Thing = { seat: '1' | '2'; name: string; gone: boolean; count?: number; evidence?: string };
/** Who spoke this turn and what they said. */
type Speaker = { seat: '1' | '2'; said: string };

/**
 * A thing found in the story has one owner, and a hero never loses it without their own player's yes. When one hero gets what the other holds, it changes hands only if the holder's player spoke this turn and their yes names it ("Oddaję mu kryształ"): then it leaves the holder's pack even if the books wrote down only the new owner. Without that yes ("Wyrywam mu kryształ") it stays where it is, both the gain and any loss of it the books wrote down, and the one who wanted it hears whose it is. A thing bought this turn is a new one from the seller, gear a hero started with is theirs, and two of a kind stay two.
 */
export function handOvers(l: Loaded, items: Thing[], turn: Speaker | null, paid: ReadonlySet<string>): { items: Thing[]; refused: { seat: '1' | '2'; name: string; holder: string }[] } {
  // A gain booked for a seat with no hero in the story is no one's: the books gave Ines's present to "seat 2" in a game for one, and that undid the hero's own giving away (ek-a32, 17.12.2026).
  const out = items.filter((i) => l.seats.some((s) => inStory(s) && String(s.seatNo) === i.seat));
  const refused: { seat: '1' | '2'; name: string; holder: string }[] = [];
  for (const got of out.filter((i) => !i.gone && i.name.trim() && !paid.has(i.seat))) {
    for (const other of l.seats.filter((s) => inStory(s) && String(s.seatNo) !== got.seat)) {
      const sheet = other.character!.sheet;
      const starting = l.bundle.ruleset.archetypes.find((a) => a.id === sheet.archetype)?.equipment ?? [];
      const held = sheet.equipment.map((e) => itemStack(e).name).find((e) => sameThing(e, got.name) && !starting.some((x) => sameThing(x, e)));
      if (!held) continue;
      const seat = String(other.seatNo) as '1' | '2';
      const lost = (i: Thing) => i.seat === seat && i.gone && sameThing(i.name, held);
      if (turn?.seat === seat && names(yesOf(turn.said), held)) {
        if (!out.some(lost)) out.push({ seat, name: held, gone: true, count: got.count ?? 1 });
        continue;
      }
      for (const drop of [got, ...out.filter(lost)]) out.splice(out.indexOf(drop), 1);
      refused.push({ seat: got.seat, name: held, holder: sheet.name });
      break;
    }
  }
  return { items: out, refused };
}

const thingKey = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
function sameThing(a: string, b: string): boolean {
  const x = thingKey(a.trim().replace(/[.!]+$/, ''));
  const y = thingKey(b.trim().replace(/[.!]+$/, ''));
  return x === y || x.startsWith(y) || y.startsWith(x);
}

/** Writes down what became of things in a hero's pack (the crate opened and emptied, a chip hidden in the cooling bottle), under each thing's own name there; returns the names whose state changed. A thing the pack does not hold is skipped. */
export function markStates(sheet: { equipment: string[]; states?: Record<string, string> }, changes: readonly { name: string; state: string }[]): string[] {
  const out: string[] = [];
  for (const c of changes) {
    const name = itemStack(c.name.trim().replace(/[.!]+$/, '')).name;
    const held = sheet.equipment.map((e) => itemStack(e).name).find((e) => sameThing(e, name)) ?? sheet.equipment.map((e) => itemStack(e).name).find((e) => sameThingName(e, name));
    const state = c.state.trim().replace(/[.!]+$/, '').replace(/^\((.*)\)$/, '$1');
    if (!held || !state || sheet.states?.[held] === state) continue;
    sheet.states = { ...(sheet.states ?? {}), [held]: state };
    out.push(held);
  }
  return out;
}

/** Puts things into a hero's pack and takes them out, so many at a time: a second waterskin makes "Bukłak z wodą ×2", one drunk dry leaves one. Returns what the player hears. */
export function packItems(sheet: { equipment: string[]; states?: Record<string, string> }, things: { name: string; gone: boolean; count?: number }[]): string[] {
  const lines: string[] = [];
  for (const t of things) {
    const name = itemStack(t.name.trim().replace(/[.!]+$/, '')).name;
    const count = Math.max(1, t.count ?? itemStack(t.name).count);
    const at = sheet.equipment.findIndex((e) => sameThing(itemStack(e).name, name));
    const held = at < 0 ? null : itemStack(sheet.equipment[at]!);
    if (t.gone) {
      if (!held) continue;
      const left = held.count - count;
      lines.push(`Z torby znika: ${itemEntry(held.name, Math.min(count, held.count))}.`);
      if (left > 0) sheet.equipment[at] = itemEntry(held.name, left);
      else {
        sheet.equipment.splice(at, 1);
        if (sheet.states) delete sheet.states[held.name];
      }
    } else if (held) {
      sheet.equipment[at] = itemEntry(held.name, held.count + count);
      lines.push(`Do torby trafia: ${itemEntry(held.name, count)}. Masz teraz ${held.count + count}.`);
    } else {
      sheet.equipment.push(itemEntry(name, count));
      lines.push(`Do torby trafia: ${itemEntry(name, count)}.`);
    }
  }
  return lines;
}

