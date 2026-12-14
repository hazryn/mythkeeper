import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { CampaignState, DiceRoll, NarrationSegmentEvent, WikiIndex, WikiPageView } from '@mythkeeper/engine';
import { ContentService } from '../src/content/content.service';
import { AppModule } from '../src/app.module';
import { Broadcaster } from '../src/game/broadcaster.service';
import { SessionService } from '../src/game/session.service';
import { TurnService, firstPerson } from '../src/game/turn.service';
import { ProgressService } from '../src/game/progress.service';
import { acceptsHero, firstNamed } from '../src/game/creator.service';
import { ImagesService } from '../src/images/images.service';
import { SceneArtService } from '../src/game/scene-art.service';
import { OllamaService } from '../src/llm/ollama.service';
import { VoiceClient } from '../src/voice/voice.client';
import { GameGateway } from '../src/game/game.gateway';
import { aftermathMessages, contextBlock } from '../src/llm/prompts';
import { FakeImages, FakeLlm, FakeVoice, RecordingBroadcaster } from './fakes';

describe('game flow (API + Postgres, fake AI)', () => {
  let app: INestApplication;
  let llm: FakeLlm;
  let voice: FakeVoice;
  let images: FakeImages;
  let bus: RecordingBroadcaster;
  let session: SessionService;
  let id: string;

  const http = () => request(app.getHttpServer());
  const state = async (): Promise<CampaignState> => (await http().get(`/api/campaigns/${id}`).expect(200)).body as CampaignState;
  const idle = async () => {
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 10));
      if (!session.isBusy(id)) return;
    }
    throw new Error('campaign queue never went idle');
  };
  const say = async (seat: number, body: Record<string, string>) => {
    await http().post(`/api/campaigns/${id}/seats/${seat}/say`).send(body).expect(201);
    await idle();
  };

  beforeAll(async () => {
    llm = new FakeLlm();
    voice = new FakeVoice();
    images = new FakeImages();
    bus = new RecordingBroadcaster();
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OllamaService)
      .useValue(llm)
      .overrideProvider(VoiceClient)
      .useValue(voice)
      .overrideProvider(ImagesService)
      .useValue(images)
      .overrideProvider(Broadcaster)
      .useValue(bus)
      .compile();
    app = mod.createNestApplication();
    await app.init();
    session = app.get(SessionService);
    const ds = app.get(DataSource);
    await ds.query('TRUNCATE campaigns, seats, characters, transcript_entries, game_events, journal_entries, npc_states CASCADE');
  });

  afterAll(async () => {
    await app.close();
  });

  it('previews a cloned voice with the GPU to itself: GM unloaded, clone freed, GM warmed up', async () => {
    const before = { unloads: llm.unloads, warmups: llm.warmups, clones: voice.unloads };
    const res = await http().post('/api/voices/preview').send({ voice: 'clone:mk-babcia', text: 'Zostaw świecę w oknie.' }).expect(200);
    expect(res.headers['content-type']).toContain('audio/wav');
    expect(llm.unloads).toBe(before.unloads + 1);
    expect(voice.unloads).toBe(before.clones + 1);
    await new Promise((r) => setImmediate(r));
    expect(llm.warmups).toBe(before.warmups + 1);
    // Piper previews leave the GM model alone.
    await http().post('/api/voices/preview').send({ voice: 'piper:pl_PL-gosia-medium', text: 'Dobry wieczór.' }).expect(200);
    expect(llm.unloads).toBe(before.unloads + 1);
  });

  it('lists the shipped campaign pack', async () => {
    const res = await http().get('/api/content/campaigns').expect(200);
    expect(res.body[0]).toMatchObject({ id: 'ostatnie-swiatlo', worldName: 'Eryndor', cover: expect.stringContaining('/media/content/worlds/eryndor/') });
  });

  it('creates a campaign in the lobby with default voices and the full tone', async () => {
    id = (await http().post('/api/campaigns').send({ packId: 'ostatnie-swiatlo' }).expect(201)).body.id;
    const s = await state();
    expect(s.phase).toBe('lobby');
    expect(s.seats.map((x) => x.seatNo)).toEqual([1, 2]);
    expect(s.voices.narrator.voice).toBe('piper:pl_PL-darkman-medium');
    expect(s.voices.mira.voice).toBe('piper:pl_PL-gosia-medium');
    // No session zero: the story always plays at full strength, with no limits set.
    expect(s.tone).toEqual({ horror: 3, gore: 3, humor: 3, violence: 3, swearing: 3, lines: '', veils: '' });
    expect(s.publicOrigin).toBe('https://test.local:5065');
  });

  it('refuses to start before anyone joins and validates input', async () => {
    await http().post(`/api/campaigns/${id}/start`).expect(400);
    await http().post(`/api/campaigns/${id}/seats/3/join`).send({ playerName: 'X' }).expect(400);
    await http().post(`/api/campaigns/${id}/seats/1/join`).send({ playerName: '' }).expect(400);
    await http().put(`/api/campaigns/${id}/tone`).send({ horror: 1 }).expect(404);
  });

  it('lets two players join and start hero creation', async () => {
    await http().post(`/api/campaigns/${id}/seats/1/join`).send({ playerName: 'Ignacy' }).expect(204);
    await http().post(`/api/campaigns/${id}/seats/2/join`).send({ playerName: 'Wenda' }).expect(204);
    await http().post(`/api/campaigns/${id}/start`).expect(204);
    await idle();
    const s = await state();
    expect(s.phase).toBe('creation');
    expect(s.seats.every((x) => x.creator?.stage === 'concept')).toBe(true);
    // The name given at the door is the hero's: the creator already knows it and asks only who the hero was.
    expect(s.seats.map((x) => x.creator!.draft.name)).toEqual(['Ignacy', 'Wenda']);
    const firstAsks = llm.calls.filter((c) => c.kind === 'complete').map((c) => c.messages[1].content);
    expect(firstAsks.some((m) => m.includes('Bohater nazywa się Ignacy: to imię podał gracz, nie pytaj o nie.'))).toBe(true);
    expect(firstAsks.some((m) => m.includes('Bohater nazywa się Wenda'))).toBe(true);
    expect(s.seats[0].creator!.options.at(-1)).toEqual({ id: 'surprise', label: 'Zaskocz mnie' });
    expect(voice.spoken.length).toBeGreaterThanOrEqual(2);
  });

  it('walks seat 1 through the creator with taps and speech', async () => {
    await say(1, { option: 'example-0' });
    let s = await state();
    expect(s.seats[0].creator!.draft.name).toBeTruthy();
    expect(s.seats[0].creator!.stage).toBe('archetype');
    expect(s.seats[0].creator!.options[0]).toMatchObject({ id: 'straznik', label: 'Strażnik', art: expect.stringContaining('archetype-straznik.jpg') });

    await say(1, { option: 'straznik' });
    await say(1, { text: 'Chyba z Durnów, z gór' });
    s = await state();
    expect(s.seats[0].creator!.draft.ancestry).toBe('durn');
    expect(s.seats[0].creator!.stage).toBe('strength');

    // "Silny" is strength in the player's own words: no model needed.
    const asked = llm.calls.length;
    await say(1, { text: 'Jest silny jak tur' });
    expect((await state()).seats[0].creator!.draft.strength).toBe('str');
    expect(llm.calls.slice(asked).filter((c) => c.kind === 'json')).toHaveLength(0);
    llm.extract.push({ appearance: 'Rudy, z blizną przez policzek', fear: 'Pająków' });
    await say(1, { text: 'Rudy, z blizną przez policzek, boi się pająków' });
    s = await state();
    expect(s.seats[0].creator!.stage).toBe('confirm');

    await say(1, { option: 'yes' });
    s = await state();
    const hero = s.seats[0].hero!;
    expect(s.seats[0].creator!.stage).toBe('done');
    expect(hero.archetypeName).toBe('Strażnik');
    expect(hero.sheet.attributes.str).toBe(3);
    expect(hero.sheet.hpMax).toBe(18);
    expect(images.rendered[0]).toContain('portrait of a tired traveler');
    expect(bus.of('asset.ready')).toHaveLength(1);
    expect(hero.portrait).toMatch(/^\/media\/storage\/characters\//);
    expect(s.phase).toBe('creation');
    expect(s.seats[0].creator!.ready).toBe(false);
  });

  it('lets the player change a finished hero by voice: looks repaint the portrait, a new strength rebuilds the sheet', async () => {
    const before = (await state()).seats[0].hero!;
    // Only the past: no new portrait.
    llm.refine.push({ backstory: 'Był flisakiem, aż rzeka zabrała mu tratwę i brata.' });
    await say(1, { text: 'Niech był kiedyś flisakiem i stracił brata na rzece' });
    let hero = (await state()).seats[0].hero!;
    expect(hero.profile.backstory).toBe('Był flisakiem, aż rzeka zabrała mu tratwę i brata.');
    expect(images.rendered).toHaveLength(1);
    expect(hero.sheet.attributes).toEqual(before.sheet.attributes);
    // New looks and a new strength: a new portrait and a sheet built for agility.
    llm.refine.push({ appearance: 'Czarne włosy związane rzemieniem, blizna przez brew', portraitPrompt: 'portrait of a black-haired man with a scar through the brow', repaint: true, strength: 'agi', say: 'Czarne włosy, zwinne ręce. Pasuje.' });
    await say(1, { text: 'Jednak czarne włosy, blizna przez brew i niech będzie zręczny' });
    hero = (await state()).seats[0].hero!;
    expect(hero.profile.appearance).toBe('Czarne włosy związane rzemieniem, blizna przez brew');
    expect(images.rendered.at(-1)).toContain('portrait of a black-haired man with a scar through the brow');
    expect(hero.sheet.attributes.agi).toBeGreaterThan(before.sheet.attributes.agi);
    expect(hero.sheet.attributes.str).toBeLessThan(before.sheet.attributes.str);
    expect(voice.spoken.at(-1)!.text).toBe('Czarne włosy, zwinne ręce. Pasuje.');
    // Back to strength for the tests that follow, then ready: the story waits for the other hero.
    llm.refine.push({ strength: 'str' });
    await say(1, { text: 'A jednak silny' });
    expect((await state()).seats[0].hero!.sheet.attributes).toEqual(before.sheet.attributes);
    await say(1, { option: 'ready' });
    const s = await state();
    expect(s.seats[0].creator!.ready).toBe(true);
    expect(s.phase).toBe('creation');
  });

  it('understands a confused answer without moving on', async () => {
    llm.extract.push({});
    const before = (await state()).seats[1].creator!.stage;
    await say(2, { text: 'eee nie wiem' });
    const s = await state();
    expect(s.seats[1].creator!.stage).toBe(before);
    expect(s.seats[1].creator!.say.startsWith('Nie do końca zrozumiałem.')).toBe(true);
  });

  it('builds seat 2 with surprises and moves to the bond question', async () => {
    llm.extract.push({ name: 'Wenda', concept: 'Zielarka z długami.', pronouns: 'ona' });
    await say(2, { option: 'surprise' });
    // "Surprise me" knows who already sits at the table, so the model's favourite name is not handed out twice.
    const seat1 = (await state()).seats[0].hero!.name;
    expect(llm.calls.filter((c) => c.kind === 'json').at(-1)!.messages[1].content).toContain(`Przy stole są już: ${seat1}. Daj temu bohaterowi inne imię`);
    llm.extract.push({ archetype: 'uzdrowiciel' });
    // Said aloud, "think of something for me" is the surprise button.
    await say(2, { text: 'Wymyśl coś za mnie' });
    expect((await state()).seats[1].creator!.draft.archetype).toBe('uzdrowiciel');
    // A people named outright wins over a polite "or surprise me" in the same breath.
    await say(2, { text: 'Chcę być z ludu Sylvar, chyba że chcesz mnie zaskoczyć' });
    expect((await state()).seats[1].creator!.draft.ancestry).toBe('sylvar');
    await say(2, { option: 'per' });
    llm.extract.push({ appearance: 'Wianek z suszonych ziół', fear: 'Ognia' });
    await say(2, { text: 'Ma wianek z ziół i boi się ognia' });
    // Options said in any case, the first one named wins, and letters inside another word are no option.
    const ruleset = app.get(ContentService).ruleset('d20-mythkeeper');
    expect(firstNamed('Wybieram Łowcę. Chcę eliminować zagrożenia w cieniu', ruleset.archetypes)?.id).toBe('lowca');
    expect(firstNamed('Niech będzie wędrowcem', ruleset.archetypes)?.id).toBe('wedrowiec');
    expect(firstNamed('Wędrowny Uzdrowiciel', ruleset.archetypes)?.id).toBe('uzdrowiciel');
    expect(firstNamed('Jest Skaarem z bagien', ruleset.ancestries)?.id).toBe('skaari');
    expect(firstNamed('Stawiam na siłę', ruleset.attributes)?.key).toBe('str');
    expect(firstNamed('Wybieram Wytrzymałość', ruleset.attributes)?.key).toBe('end');
    expect(firstNamed('Zręcznością, oczywiście', ruleset.attributes)?.key).toBe('agi');
    // Agreement in the player's own words, not only the button; a "yes, but" is a change.
    expect(acceptsHero('To brzmi super! Bardzo mi się podoba ten kontrast.')).toBe(true);
    expect(acceptsHero('Tak, ale zmień jej imię')).toBe(false);
    expect(acceptsHero('Nie podoba mi się')).toBe(false);
    await say(2, { text: 'Świetnie, tak zostaw' });
    expect((await state()).phase).toBe('creation');
    await say(2, { option: 'ready' });
    const s = await state();
    expect(s.seats[1].hero).toMatchObject({ name: 'Wenda', archetypeName: 'Wędrowny Uzdrowiciel', ancestryName: 'Sylvar' });
    expect(s.phase).toBe('bond');
    expect(voice.spoken.at(-1)!.text).toBe(s.bondQuestion);
  });

  it('answers the bond question and opens the adventure in the tavern', async () => {
    bus.events = [];
    llm.narration.push('NARRATOR: Wchodzicie z deszczu do gospody. Pachnie chlebem i mokrym psem.\nMIRA: Siadajcie. Trzy kubki, bo jeden zawsze ktoś zabiera.\nWIT: Ja zapisuję tych, co nie płacą.');
    await say(1, { text: 'Oboje jesteśmy winni Mirze pieniądze' });
    const s = await state();
    expect(s.phase).toBe('playing');
    expect(s.bond).toBe('Oboje są winni Mirze pieniądze.');
    expect(s.location).toMatchObject({ id: 'gospoda', name: 'Gospoda Mirelli', image: expect.stringContaining('loc-gospoda.jpg'), ambience: 'tavern' });
    const segs = bus.of<NarrationSegmentEvent>('narration.segment');
    // The bond summary is spoken first, then the opening scene.
    expect(segs[0]).toMatchObject({ speaker: 'narrator', text: 'Długi łączą mocniej niż krew.' });
    expect(segs.slice(1).map((x) => x.speaker)).toEqual(['narrator', 'narrator', 'mira', 'wit']);
    expect(segs.every((x) => x.audioUrl?.startsWith('/media/storage/campaigns/'))).toBe(true);
    const miraVoice = voice.spoken.find((v) => v.text.startsWith('Siadajcie'))!.voice.voice;
    expect(miraVoice).toBe('piper:pl_PL-gosia-medium');
    // Every line carries a Piper stand-in, used when a cloned voice does not fit on the GPU.
    // The stand-in speaks with its own style from the pack, not the clone's.
    expect(voice.spoken.find((v) => v.text.startsWith('Siadajcie'))!.fallback).toMatchObject({ voice: 'piper:pl_PL-gosia-medium', speed: 1.08, pitch: 0 });
    expect(voice.spoken.find((v) => v.text.startsWith('Wchodzicie'))!.fallback).toMatchObject({ voice: 'piper:pl_PL-darkman-medium' });
    expect(s.journal.map((j) => j.text)).toContain('Gospodyni stawia pusty kubek każdego wieczoru.');
    // The story's first part is marked in the journal, for the phone and the chronicle.
    expect(s.journal[0]).toMatchObject({ kind: 'chapter', text: 'I. Przybysze' });
    expect(s.npcs.find((n) => n.id === 'mira')).toMatchObject({ met: true, attitude: 2 });
    expect(s.suggestions['1']).toHaveLength(3);
    expect(bus.events.filter((e) => e.event === 'private.message')).toEqual([{ event: 'private.message', payload: { seatNo: 2, text: 'Kątem oka widzisz, że nieznajomy nie oddycha.' }, seat: 2 }]);
  });

  it('rolls dice through the engine and narrates the outcome (voice input)', async () => {
    bus.events = [];
    app.get(TurnService).rng = () => 0.7; // d20 = 15
    llm.narration.push('NARRATOR: Mira mięknie.\nMIRA: Dobra. Mój brat. Albo ktoś, kto nim był.');
    const res = await http().post(`/api/campaigns/${id}/seats/2/say`).attach('audio', Buffer.from('fake-webm'), { filename: 'a.webm', contentType: 'audio/webm' }).expect(201);
    expect(res.body.text).toBe('Próbuję przekonać Mirę, żeby powiedziała prawdę.');
    await idle();
    const [roll] = bus.of<DiceRoll>('dice.rolled');
    // Wenda: cha 0, persuasion trained (+2) -> 15 + 2 = 17 vs 10
    expect(roll).toMatchObject({ seatNo: 2, heroName: 'Wenda', skill: 'persuasion', skillName: 'Perswazja', dc: 10, kept: 15, total: 17, outcome: 'full_success', outcomeLabel: 'Pełny sukces' });
    const task = llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;
    expect(task).toContain('Pełny sukces');
    expect(task).toContain('Perswazja, trudność 10, wynik 17');
    const system = llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content;
    expect(system).toContain('mocny horror');
    expect(system).toContain('brutalnie i dosłownie');
    expect(system).toContain('soczyste przekleństwa');
    expect(system).not.toContain('Twarde granice');
    expect(system).toContain('MIRA = Mirella Venn');
    expect(bus.of('player.said')[0]).toMatchObject({ seatNo: 2, heroName: 'Wenda' });
    expect(bus.of('narration.done')).toHaveLength(1);
  });

  it('ignores table talk without narrating', async () => {
    bus.events = [];
    llm.interpret = { ...llm.interpret, kind: 'TABLE_TALK', skill: '', difficulty: 0 };
    const streams = llm.calls.filter((c) => c.kind === 'stream').length;
    await say(1, { text: 'Kochanie, zrobisz herbatę?' });
    expect(llm.calls.filter((c) => c.kind === 'stream').length).toBe(streams);
    expect(bus.of('narration.segment')).toHaveLength(0);
    expect(bus.of('dice.rolled')).toHaveLength(0);
    // Off the record: the table takes the subtitle down, and the line is gone from the transcript the GM, the summaries and the phones read.
    const [said] = bus.of<{ turnId: string }>('player.said');
    expect(bus.of('player.unsaid')).toEqual([{ turnId: said!.turnId }]);
    expect((await state()).transcript.some((t) => t.text.includes('herbatę'))).toBe(false);
    const ctx = await session.context(await session.load(id));
    expect(ctx.recent.some((r) => r.text.includes('herbatę'))).toBe(false);
  });

  it('replays the last GM turn and changes voices', async () => {
    bus.events = [];
    await http().post(`/api/campaigns/${id}/replay`).expect(204);
    expect(bus.of<NarrationSegmentEvent>('narration.segment').map((s) => s.speaker)).toEqual(['narrator', 'mira']);
    await http().put(`/api/campaigns/${id}/voices/narrator`).send({ voice: 'clone:mk-przemek', speed: 1, pitch: 0, exaggeration: 0.7 }).expect(204);
    await http().put(`/api/campaigns/${id}/voices/nobody`).send({ voice: 'clone:x', speed: 1, pitch: 0, exaggeration: 0.7 }).expect(400);
    expect((await state()).voices.narrator.voice).toBe('clone:mk-przemek');
  });

  it('speaks a cloned speaker with the Piper stand-in at the table when clones have no GPU of their own', async () => {
    llm.interpret = { ...llm.interpret, kind: 'GM_QUESTION', skill: '', difficulty: 0 };
    llm.narration.push('NARRATOR: Latarnia gaśnie co noc, odkąd ktoś zaczął liczyć.');
    const before = voice.spoken.length;
    await say(1, { text: 'Czy latarnia gaśnie co noc?' });
    const line = voice.spoken.slice(before).find((v) => v.text.startsWith('Latarnia'))!;
    // The stand-in keeps the pack's own style for that voice, not the clone's settings.
    expect(line.voice).toMatchObject({ voice: 'piper:pl_PL-darkman-medium', speed: 1, pitch: 0 });
    expect((await state()).liveClones).toBe(false);
  });

  it('gives the pack\'s narrator the world\'s library narrator, but never replaces one the table chose', async () => {
    const before = await state();
    const narratorLib = { id: 'clone:lib-m06-mls', kind: 'library' as const, name: 'lektor', deletable: false as const, gender: 'male' as const, register: 'low' as const };
    voice.library = [narratorLib, { ...narratorLib, id: 'clone:lib-k1', gender: 'female' as const, register: 'mid' as const }];
    // Chosen in the workshop: stays.
    await http().post(`/api/campaigns/${id}/voices/cast`).expect(200);
    expect((await state()).voices.narrator).toEqual(before.voices.narrator);
    // The pack's own narrator: the world's library narrator takes over, with the pack's pace.
    await http().put(`/api/campaigns/${id}/voices/narrator`).send({ voice: 'piper:pl_PL-darkman-medium', speed: 1, pitch: 0, exaggeration: 0.5 }).expect(204);
    await http().post(`/api/campaigns/${id}/voices/cast`).expect(200);
    expect((await state()).voices.narrator).toEqual({ voice: 'clone:lib-m06-mls', speed: 1, pitch: 0, exaggeration: 0.5 });
    voice.library = [];
    await app.get(DataSource).query(`UPDATE campaigns SET voices = $2 WHERE id = $1`, [id, JSON.stringify(before.voices)]);
  });

  it('deals the voice library out to the people of the story, each their own, the child and the narrator untouched', async () => {
    const before = await state();
    await http().post(`/api/campaigns/${id}/voices/cast`).expect(400);
    const lib = (n: number, gender: 'female' | 'male', register: 'low' | 'mid' | 'high') => ({ id: `clone:lib-${gender[0]}${n}`, kind: 'library' as const, name: `${n}`, deletable: false as const, gender, register });
    voice.library = [lib(1, 'female', 'mid'), lib(2, 'female', 'low'), ...[1, 2, 3, 4, 5].map((n) => lib(10 + n, 'male', n <= 3 ? 'low' : 'mid')), lib(20, 'male', 'high')];
    const r = await http().post(`/api/campaigns/${id}/voices/cast`).expect(200);
    const after = await state();
    voice.library = [];
    const npcs = ['bogumil', 'edrik', 'mira', 'nieznajomy', 'salen', 'wit'];
    expect(r.body.cast).toBe(npcs.length);
    const dealt = npcs.map((n) => after.voices[n]!.voice);
    expect(dealt.every((v) => v.startsWith('clone:lib-'))).toBe(true);
    expect(new Set(dealt).size).toBe(npcs.length);
    expect(after.voices.mira).toMatchObject({ voice: 'clone:lib-f1', speed: 1.08, pitch: 0, exaggeration: 0.6 });
    expect(after.voices.salen!.voice).toBe('clone:lib-m20');
    // Iria is a child: the library has no voice for her, she keeps the pack's.
    expect(after.voices.iria).toEqual(before.voices.iria);
    expect(after.voices.narrator).toEqual(before.voices.narrator);
    // At the table without live clones, Mira speaks with her own Piper voice and style from the pack.
    llm.interpret = { ...llm.interpret, kind: 'GM_QUESTION', skill: '', difficulty: 0 };
    llm.narration.push('MIRA: Płacicie z góry.');
    const spoken = voice.spoken.length;
    await say(1, { text: 'Ile za nocleg?' });
    const line = voice.spoken.slice(spoken).find((v) => v.text.startsWith('Płacicie'))!;
    expect(line.voice).toMatchObject({ voice: 'piper:pl_PL-gosia-medium', speed: 1.08, pitch: 0 });
    await app.get(DataSource).query(`UPDATE campaigns SET voices = $2 WHERE id = $1`, [id, JSON.stringify(before.voices)]);
  });

  describe('combat', () => {
    /** RNG for mixed dice: each entry is [sides, face] in the order the engine rolls them. */
    const rolls = (...seq: [number, number][]) => {
      const queue = [...seq];
      return () => {
        const next = queue.shift();
        if (!next) throw new Error('rng sequence exhausted');
        return (next[0] === 0 ? 0 : (next[1] - 1) / next[0]) + 0.0001;
      };
    };
    const act = (over: Record<string, unknown>) => {
      llm.interpret = { kind: 'GAME_ACTION', action: 'NONE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '', ...over };
    };
    const lastTask = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;
    const lastSystem = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content;
    const hero = async (seat: 1 | 2) => (await state()).seats[seat - 1].hero!.sheet;

    afterEach(() => {
      llm.aftermathPatch = {};
    });

    it('moves to the forest edge, where the GM learns what may attack', async () => {
      // In the inn nothing may attack: the GM is told so, or it brings a monster through the door that the engine cannot fight.
      act({ kind: 'GM_QUESTION' });
      await say(1, { text: 'Co słychać za oknem?' });
      expect(lastSystem()).toContain('Tu nie ma istot do walki');
      act({ action: 'MOVE', target: 'skraj-boru' });
      llm.aftermathPatch = { moveTo: 'skraj-boru', npcsPresent: [] };
      await say(1, { text: 'Idziemy na skraj boru' });
      const s = await state();
      expect(s.location?.id).toBe('skraj-boru');
      expect(s.encounter).toBeNull();
      // The map: the inn (start) and the forest edge are visited, the roads out of them are known by name, the graveyard stays under the fog.
      const places = new Map(s.map!.places.map((p) => [p.id, p]));
      expect(s.map!.image).toMatch(/\/assets\/map\.jpg$/);
      expect(places.get('skraj-boru')).toMatchObject({ visited: true, current: true });
      expect(places.get('gospoda')).toMatchObject({ visited: true, current: false });
      expect(places.get('plac')).toMatchObject({ visited: false });
      expect(places.get('stary-most')).toMatchObject({ visited: false });
      expect(places.has('cmentarz')).toBe(false);
      act({ kind: 'GM_QUESTION' });
      await say(1, { text: 'Co widzę między drzewami?' });
      expect(lastSystem()).toContain('Możliwe zagrożenia w tym miejscu');
      expect(lastSystem()).toContain('wilk-z-boru = Wilk z Sylvennaru');
    });

    it('a lasting change stays with the place, once, and the GM sees it on the next turn', async () => {
      act({ action: 'EXAMINE', skill: '', difficulty: 0 });
      llm.aftermathPatch = { placeChange: 'Na skraju boru płonie ognisko z mokrych gałęzi' };
      await say(1, { text: 'Rozpalam ognisko z gałęzi' });
      llm.aftermathPatch = { placeChange: 'Ognisko z mokrych gałęzi płonie na skraju boru.' };
      await say(1, { text: 'Dokładam do ognia' });
      llm.aftermathPatch = {};
      const s = await state();
      expect(s.location?.changes).toEqual(['Na skraju boru płonie ognisko z mokrych gałęzi.']);
      expect(s.map!.places.find((p) => p.id === 'skraj-boru')!.notes).toEqual(['Na skraju boru płonie ognisko z mokrych gałęzi.']);
      // Places only heard of keep their secrets.
      expect(s.map!.places.find((p) => p.id === 'plac')!.notes).toEqual([]);
      act({ kind: 'GM_QUESTION' });
      await say(1, { text: 'Co widać przy ognisku?' });
      expect(lastSystem()).toContain('Bohaterowie zostawili tu trwałe ślady (to jest teraz prawda o tym miejscu, uwzględniaj je): Na skraju boru płonie ognisko z mokrych gałęzi.');
    });

    it('a hidden place stays off the map and out of reach until the heroes find the way in', async () => {
      const ds = app.get(DataSource);
      const [{ location_id: from, npcs_present: present }] = await ds.query(`SELECT location_id, npcs_present FROM campaigns WHERE id = $1`, [id]);
      // From the inn the well is out of reach: the scribe is not even offered it, and if it still says so the heroes end up next door, on the square.
      await ds.query(`UPDATE campaigns SET location_id = 'gospoda' WHERE id = $1`, [id]);
      act({ action: 'EXAMINE', skill: '', difficulty: 0 });
      llm.aftermathPatch = { moveTo: 'pod-studnia' };
      await say(1, { text: 'Idę do podziemi' });
      llm.aftermathPatch = {};
      const scribe = llm.calls.filter((c) => c.kind === 'json').map((c) => c.messages.map((m) => m.content).join('\n')).filter((t) => t.includes('- moveTo:')).at(-1)!;
      expect(scribe).toMatch(/moveTo: [^\n]*Dozwolone: [^\n]*plac/);
      expect(scribe).not.toMatch(/moveTo: [^\n]*pod-studnia/);
      expect((await state()).location?.id).toBe('plac');
      let s = await state();
      expect(s.map!.places.map((p) => p.id)).not.toContain('pod-studnia');
      expect(s.map!.places.find((p) => p.id === 'plac')!.exits).not.toContain('pod-studnia');
      act({ action: 'EXAMINE', skill: '', difficulty: 0 });
      llm.aftermathPatch = { moveTo: 'pod-studnia' };
      await say(1, { text: 'Schodzę po linie do studni' });
      llm.aftermathPatch = {};
      s = await state();
      expect(s.location?.id).toBe('pod-studnia');
      expect(s.map!.places.find((p) => p.id === 'pod-studnia')).toMatchObject({ visited: true, current: true, exits: ['plac'] });
      // Once found, the way down is known: back from the inn in one go.
      await ds.query(`UPDATE campaigns SET location_id = 'gospoda' WHERE id = $1`, [id]);
      act({ action: 'EXAMINE', skill: '', difficulty: 0 });
      llm.aftermathPatch = { moveTo: 'pod-studnia' };
      await say(1, { text: 'Wracam do podziemi' });
      llm.aftermathPatch = {};
      expect((await state()).location?.id).toBe('pod-studnia');
      await ds.query(`UPDATE campaigns SET location_id = $2, npcs_present = $3 WHERE id = $1`, [id, from, present]);
    });

    it('finds the people left behind where they were when the heroes come back, but not those who walked off', async () => {
      const ds = app.get(DataSource);
      const [{ location_id: from, npcs_present: present }] = await ds.query(`SELECT location_id, npcs_present FROM campaigns WHERE id = $1`, [id]);
      await ds.query(`UPDATE campaigns SET location_id = 'gospoda', npcs_present = ARRAY['wit', 'mira'], whereabouts = '{"wit": "gospoda", "mira": "gospoda"}' WHERE id = $1`, [id]);
      const go = async (to: string, text: string, npcsPresent: string[]) => {
        act({ action: 'MOVE', target: to });
        llm.aftermathPatch = { moveTo: to, npcsPresent };
        await say(1, { text });
      };
      const presentNow = async () => (await ds.query(`SELECT npcs_present FROM campaigns WHERE id = $1`, [id]))[0].npcs_present as string[];
      // Wit comes along to the square, Mira stays at the inn.
      await go('plac', 'Wychodzimy na plac, Wit idzie z nami', ['wit']);
      expect(await presentNow()).toEqual(['wit']);
      // Back at the inn the scribe names nobody, yet Mira is still there where she was left, and Wit with the heroes.
      await go('gospoda', 'Wracamy do gospody', ['wit']);
      expect((await presentNow()).sort()).toEqual(['mira', 'wit']);
      // Talking to Wit only, the scribe names just him: Mira, whom the story did not even mention, has not left.
      act({ action: 'NONE' });
      llm.aftermathPatch = { npcsPresent: ['wit'] };
      llm.narration = ['NARRATOR: Grabarz kiwa głową i odkłada łopatę.'];
      await say(1, { text: 'Podchodzę do grabarza' });
      expect((await presentNow()).sort()).toEqual(['mira', 'wit']);
      // Mira walks off while the heroes stay: next time they come back she is not waiting.
      act({ action: 'NONE' });
      llm.aftermathPatch = { npcsPresent: ['wit'] };
      llm.narration = ['NARRATOR: Gospodyni zarzuca chustę i wychodzi w deszcz.'];
      await say(1, { text: 'Patrzę, jak wychodzi' });
      await go('plac', 'Idziemy na plac', []);
      await go('gospoda', 'Wracamy do gospody', []);
      expect(await presentNow()).toEqual(['wit']);
      llm.aftermathPatch = {};
      await ds.query(`UPDATE campaigns SET location_id = $2, npcs_present = $3, whereabouts = '{}' WHERE id = $1`, [id, from, present]);
    });

    it('starts a fight only with creatures that may appear here', async () => {
      bus.events = [];
      app.get(TurnService).rng = () => 0.5;
      act({ action: 'EXAMINE', skill: 'perception', difficulty: 10 });
      llm.aftermathPatch = { combat: ['wilk-z-boru', 'wilk-z-boru', 'rabus'] };
      await say(1, { text: 'Nasłuchuję, co szeleści w krzakach' });
      const aftermathPrompt = llm.calls.filter((c) => c.kind === 'json').at(-1)!.messages[0].content;
      expect(aftermathPrompt).toContain('Dozwolone: wilk-z-boru, szeptacz, popielnik, straznik-korzeni');
      const s = await state();
      expect(s.encounter?.foes.map((f) => [f.uid, f.name, f.condition])).toEqual([
        ['wilk-z-boru-1', 'Wilk z Sylvennaru 1', 'bez szwanku'],
        ['wilk-z-boru-2', 'Wilk z Sylvennaru 2', 'bez szwanku'],
      ]);
      expect(s.encounter?.foes[0].portrait).toContain('/worlds/eryndor/assets/enemy-wilk-z-boru.jpg');
      expect(s.location?.music).toBe('combat');
      expect(bus.of('combat.started')[0]).toMatchObject({ foes: ['Wilk z Sylvennaru 1', 'Wilk z Sylvennaru 2'] });
    });

    it('rolls the attack in the engine; the foes wait until both heroes have acted', async () => {
      bus.events = [];
      // Ignacy: Strength 3 + 2 = +5 to hit, sword k8 + 3. 15 + 5 = 20 against Defense 12, 6 + 3 = 9 damage: the wolf (9 HP) falls.
      app.get(TurnService).rng = rolls([20, 15], [8, 6]);
      act({ action: 'ATTACK', target: 'wilk-z-boru-1' });
      await say(1, { text: 'Rąbię pierwszego wilka mieczem' });
      const [roll] = bus.of<DiceRoll>('dice.rolled');
      expect(roll).toMatchObject({ seatNo: 1, skill: 'attack', skillName: 'Atak: Miecz', dc: 12, kept: 15, total: 20, outcomeLabel: 'Trafienie' });
      expect(roll.attack).toMatchObject({ target: 'Wilk z Sylvennaru 1', hit: true, damage: 9, condition: 'pokonany' });
      expect(lastTask()).toContain('Ignacy atakuje Wilk z Sylvennaru 1 (Miecz): trafia, 9 obrażeń. Wilk z Sylvennaru 1 pada pokonany.');
      expect(lastTask()).toContain('Teraz kolej: Wenda');
      expect(bus.of('combat.foes')).toHaveLength(0);
      const s = await state();
      expect(s.encounter).toMatchObject({ round: 1, acted: [1] });
      expect(s.encounter?.foes[0]).toMatchObject({ down: true, condition: 'pokonany' });
    });

    it('a hero who already acted this round waits: no second attack', async () => {
      bus.events = [];
      act({ action: 'ATTACK', target: null });
      await say(1, { text: 'Atakuję Wilk z Sylvennaru 2, bronią: Miecz' });
      expect(bus.of('dice.rolled')).toHaveLength(0);
      expect(lastTask()).toContain('Ignacy już działał w tej rundzie');
      expect(lastTask()).toContain('Teraz kolej: Wenda');
      expect((await state()).encounter).toMatchObject({ round: 1, acted: [1] });
    });

    it('lets the foes strike back once every standing hero has acted', async () => {
      bus.events = [];
      const before = await hero(2);
      // Wenda misses (2 + 2 = 4), then the remaining wolf picks a target (Wenda), rolls 18 + 4 and bites for 5.
      app.get(TurnService).rng = rolls([20, 2], [2, 2], [20, 18], [6, 5]);
      act({ action: 'ATTACK', target: 'wilk-z-boru-2' });
      await say(2, { text: 'Tnę drugiego wilka sierpem' });
      const [strike] = bus.of<{ strikes: { attacker: string; target: string; hit: boolean; damage: number }[] }>('combat.foes');
      expect(strike.strikes).toEqual([expect.objectContaining({ attacker: 'Wilk z Sylvennaru 2', target: 'Wenda', hit: true, damage: 5 })]);
      expect(bus.of('hero.changed')).toEqual([expect.objectContaining({ seatNo: 2, delta: -5, hp: before.hp - 5 })]);
      // The roll asks the screens to keep the outcome until the narrator has told it; the wound comes after the blow.
      const order = bus.events.map((e) => e.event as string);
      expect(order.indexOf('conceal')).toBeGreaterThan(-1);
      expect(order.indexOf('conceal')).toBeLessThanOrEqual(order.indexOf('dice.rolled'));
      expect(order.indexOf('combat.foes')).toBeLessThan(order.indexOf('hero.changed'));
      expect((await hero(2)).hp).toBe(before.hp - 5);
      expect(lastTask()).toContain('Wenda atakuje Wilk z Sylvennaru 2 (Sierp): pudło');
      expect(lastTask()).toContain('Wilk z Sylvennaru 2 atakuje (kły) Wenda: trafia, 5 obrażeń');
      expect(lastTask()).toContain('Zaczyna się runda 2');
      expect((await state()).encounter).toMatchObject({ round: 2, acted: [] });
    });

    it("heals with the healer's hands, and the fight can end without a winner", async () => {
      bus.events = [];
      const before = await hero(2);
      app.get(TurnService).rng = rolls([6, 4]);
      act({ action: 'HEAL' });
      llm.aftermathPatch = { combatOver: true };
      await say(2, { text: 'Opatruję się ziołami' });
      const after = await hero(2);
      const gain = Math.min(before.hpMax, before.hp + 4 + Math.max(0, before.attributes.per)) - before.hp;
      expect(after.hp).toBe(before.hp + gain);
      expect(after.spent).toEqual({ 'rece-uzdrowiciela': 1 });
      expect(bus.of('hero.changed')).toEqual([expect.objectContaining({ seatNo: 2, delta: gain })]);
      expect(lastTask()).toContain('Wenda leczy siebie (Ręce uzdrowiciela (zostało 2 na dziś))');
      expect(bus.of('combat.ended')).toEqual([expect.objectContaining({ how: 'over' })]);
      const s = await state();
      expect(s.encounter).toBeNull();
      expect(s.location?.music).not.toBe('combat');
    });

    it('a failed risky action hurts; the engine rolls the wound', async () => {
      bus.events = [];
      const before = await hero(1);
      // Athletics +5: 3 + 5 = 8 against 15 is a failure; risk 2 rolls k6 = 4.
      app.get(TurnService).rng = rolls([20, 3], [6, 4]);
      act({ action: 'SKILL_CHECK', skill: 'athletics', difficulty: 15, risk: 2 });
      // Right after a fight has ended, more beasts mentioned in the dark do not start a new one.
      llm.aftermathPatch = { combat: ['wilk-z-boru'] };
      await say(1, { text: 'Wspinam się po śliskim kamieniu granicznym' });
      expect((await state()).encounter).toBeNull();
      expect((await hero(1)).hp).toBe(before.hp - 4);
      expect(lastTask()).toContain(`Ignacy odnosi ranę: traci 4 zdrowia (teraz ${before.hp - 4} z ${before.hpMax}`);
      expect(bus.of('hero.changed')).toEqual([expect.objectContaining({ seatNo: 1, delta: -4 })]);
    });

    it('an attack outside a fight deals no wounds and starts nothing the GM has not shown', async () => {
      bus.events = [];
      act({ action: 'ATTACK', target: 'wilk' });
      await say(1, { text: 'Dobijam jeszcze raz tego wilka' });
      expect(bus.of('dice.rolled')).toHaveLength(0);
      expect((await state()).encounter).toBeNull();
      expect(lastTask()).toContain('nie trwa żadna walka i silnik nie zadał żadnych ran');
      // The wolf lurks in this place, so the GM is told to reveal it by name rather than let the blow hit nothing.
      expect(lastTask()).toMatch(/ujawnij to teraz jako .*Wilk/);
    });

    it('attacking a creature the GM has just shown starts the fight with that attack', async () => {
      bus.events = [];
      act({ kind: 'GM_QUESTION' });
      llm.narration.push('NARRATOR: Spomiędzy drzew wychodzi Szeptacz i powtarza twoje wczorajsze słowa.');
      await say(2, { text: 'Co tam stoi?' });
      app.get(TurnService).rng = rolls([20, 1]);
      act({ action: 'ATTACK', target: 'szeptacz' });
      await say(2, { text: 'Rzucam się na szeptacza z sierpem' });
      expect(bus.of('combat.started')).toHaveLength(1);
      expect(bus.of<DiceRoll>('dice.rolled')[0]).toMatchObject({ skill: 'attack', outcomeLabel: 'Pudło' });
      expect((await state()).encounter?.foes.map((f) => f.name)).toEqual(['Szeptacz']);
      // Fleeing one foe is DC 11 exactly, not snapped to 10. Fails on 1; the Szeptacz then picks a hero and misses with a 1.
      bus.events = [];
      app.get(TurnService).rng = rolls([20, 1], [2, 1], [20, 1]);
      act({ action: 'FLEE', skill: 'athletics' });
      await say(1, { text: 'Uciekam z walki' });
      expect(bus.of<DiceRoll>('dice.rolled')[0]).toMatchObject({ skill: 'athletics', dc: 11 });
      expect(lastTask()).toContain('Ucieczka się nie udaje');
      const ds = app.get(DataSource);
      await ds.query('UPDATE campaigns SET encounter = NULL WHERE id = $1', [id]);
    });

    it('healing someone at full health uses nothing up', async () => {
      const ds = app.get(DataSource);
      const [{ character_id }] = await ds.query('SELECT character_id FROM seats WHERE campaign_id = $1 AND seat_no = 2', [id]);
      await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{hp}', sheet->'hpMax') WHERE id = $1`, [character_id]);
      bus.events = [];
      const before = await hero(2);
      act({ action: 'HEAL' });
      await say(2, { text: 'Leczę się mocą uzdrowiciela' });
      expect(lastTask()).toContain('Wenda jest cały i zdrowy: nie ma czego leczyć');
      expect((await hero(2)).spent).toEqual(before.spent);
      expect(bus.of('hero.changed')).toHaveLength(0);
    });

    it('a hero on the edge cannot act; a night in the open is only a short rest', async () => {
      const ds = app.get(DataSource);
      const [{ character_id }] = await ds.query('SELECT character_id FROM seats WHERE campaign_id = $1 AND seat_no = 1', [id]);
      await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{hp}', '0') WHERE id = $1`, [character_id]);
      act({ action: 'SKILL_CHECK', skill: 'perception', difficulty: 10 });
      bus.events = [];
      await say(1, { text: 'Rozglądam się' });
      expect(bus.of('dice.rolled')).toHaveLength(0);
      expect(lastTask()).toContain('Ignacy jest na krawędzi');
      const spent = (await hero(2)).spent;
      // k6 = 3 for each hero in seat order.
      app.get(TurnService).rng = rolls([6, 3], [6, 3]);
      act({ action: 'REST' });
      await say(2, { text: 'Rozbijamy obóz i śpimy' });
      const h = await hero(1);
      expect(h.hp).toBe(3 + Math.max(0, h.attributes.end));
      expect((await hero(2)).spent).toEqual(spent);
      expect(lastTask()).toContain('niebezpiecznym miejscu');
    });
  });

  it('when everyone falls outside a fight, the story goes on: a defeat, not a dead end', async () => {
    const ds = app.get(DataSource);
    await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{hp}', '0') WHERE id IN (SELECT character_id FROM seats WHERE campaign_id = $1)`, [id]);
    // They fell far from the inn: the story defeat carries them back to the refuge of the pack.
    await ds.query(`UPDATE campaigns SET location_id = 'skraj-boru' WHERE id = $1`, [id]);
    bus.events = [];
    llm.interpret = { kind: 'GAME_ACTION', action: 'SKILL_CHECK', target: null, skill: 'athletics', difficulty: 10, helped: false, risk: 0, reason: '' };
    await say(1, { text: 'Próbuję wstać' });
    const s = await state();
    expect(s.seats.map((x) => x.hero!.sheet.hp)).toEqual([1, 1]);
    expect(s.location!.id).toBe('gospoda');
    const task = llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;
    expect(task).toContain('porażkę fabularną');
    expect(task).toContain('budzą się później w miejscu Gospoda Mirelli');
    expect(task).toContain('Nie wymyślaj niewoli');
    expect(bus.of('hero.changed')).toHaveLength(2);
  });

  describe('hands-free speech', () => {
    const openMic = (seat: number, level: number) =>
      http().post(`/api/campaigns/${id}/seats/${seat}/say`).attach('audio', Buffer.from('RIFF....WAVE'), 'speech.wav').field('handsFree', '1').field('level', String(level)).expect(201);
    const plays = () => bus.of('player.said').length;
    afterEach(() => {
      voice.heard = 'Próbuję przekonać Mirę, żeby powiedziała prawdę.';
    });

    it('drops what the recogniser invents from noise', async () => {
      bus.events = [];
      voice.heard = 'Napisy stworzone przez społeczność Amara.org';
      const res = await openMic(1, -30);
      await idle();
      expect(res.body).toMatchObject({ ignored: 'noise' });
      expect(plays()).toBe(0);
    });

    it('drops the table voice picked up by a phone, but plays a player who repeats its words', async () => {
      // A fresh turn (the fake GM's usual lines are repeats by now, and repeats are not read again).
      llm.interpret = { kind: 'GAME_ACTION', action: 'EXAMINE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.narration.push('NARRATOR: Wiatr szarpie okiennicami, a w kominie coś długo i głucho stuka.\nNARRATOR: Co robicie?');
      await say(1, { text: 'Słucham wiatru' });
      // The longest line of the table's latest turn: echo is judged only against what was said last.
      const table = (await state()).transcript.filter((t) => !t.speaker.startsWith('seat:'));
      const gm = table.filter((t) => t.turnId === table.at(-1)!.turnId).sort((a, b) => b.text.length - a.text.length)[0]!;
      expect(gm.text.split(' ').length).toBeGreaterThanOrEqual(6);
      bus.events = [];
      voice.heard = gm.text;
      expect((await openMic(1, -30)).body).toMatchObject({ ignored: 'echo' });
      await idle();
      expect(plays()).toBe(0);
      // Push to talk is never screened: the player pressed the button on purpose.
      await http().post(`/api/campaigns/${id}/seats/1/say`).attach('audio', Buffer.from('RIFF....WAVE'), 'speech.wav').expect(201);
      await idle();
      expect(plays()).toBe(1);
    });

    it('tells the phones when the table speaks: across screens, on joining, and when a screen leaves', async () => {
      const gateway = app.get(GameGateway);
      const sock = (sid: string) => ({ id: sid, data: {} as Record<string, unknown>, join: async () => undefined, emit: jest.fn() });
      const speaking = () => bus.of('table.speaking').map((e) => e.speaking);
      bus.events = [];
      const tv = sock('tv-1');
      const second = sock('tv-2');
      // The voice message right behind the join must count, even before the join has finished.
      const joined = gateway.join(tv as never, { campaignId: id, role: 'table' });
      gateway.voice(tv as never, { speaking: true });
      await joined;
      await gateway.join(second as never, { campaignId: id, role: 'table' });
      gateway.voice(second as never, { speaking: true });
      gateway.voice(tv as never, { speaking: false });
      expect(speaking()).toEqual([true]);
      const phone = sock('phone-1');
      await gateway.join(phone as never, { campaignId: id, role: 'player', seatNo: 1 });
      expect(phone.emit).toHaveBeenCalledWith('table.speaking', { speaking: true });
      gateway.handleDisconnect(second as never);
      expect(speaking()).toEqual([true, false]);
      // A socket that never joined as the table cannot hold the phones.
      gateway.voice(phone as never, { speaking: true });
      expect(speaking()).toEqual([true, false]);
      gateway.handleDisconnect(tv as never);
      gateway.handleDisconnect(phone as never);
    });

    it('keeps one sentence heard by both phones only from the louder one, and tells the interpreter it was an open microphone', async () => {
      bus.events = [];
      voice.heard = 'Idziemy razem do kapliczki za mostem';
      const [quiet, loud] = await Promise.all([openMic(2, -41), openMic(1, -24)]);
      await idle();
      expect(quiet.body).toMatchObject({ ignored: 'crosstalk' });
      expect(loud.body.ignored).toBeUndefined();
      expect(bus.of('player.said')).toEqual([expect.objectContaining({ seatNo: 1, text: 'Idziemy razem do kapliczki za mostem' })]);
      const interpret = llm.calls.filter((c) => c.kind === 'json').find((c) => c.messages[1].content.includes('kapliczki'))!;
      expect(interpret.messages[1].content).toContain('otwarty mikrofon');
    });
  });

  describe('progress and the chronicle', () => {
    it('describes an item from the pack when a player asks, once for every table', async () => {
      const s = await state();
      const items = s.seats[0].hero!.items;
      const gear = items.find((i) => i.kind !== 'potion')!;
      expect(gear.about).toBeUndefined();
      const before = llm.abouts;
      const first = (await http().get(`/api/campaigns/${id}/seats/1/items/about`).query({ name: gear.name }).expect(200)).body;
      expect(first).toEqual({ about: expect.stringContaining('Stara rzecz') });
      await http().get(`/api/campaigns/${id}/seats/1/items/about`).query({ name: gear.name }).expect(200);
      expect(llm.abouts).toBe(before + 1);
      // Written once, it comes with the sheet from then on.
      expect((await state()).seats[0].hero!.items.find((i) => i.name === gear.name)!.about).toBe(first.about);
      // Only what the hero carries: the model is not a free oracle.
      await http().get(`/api/campaigns/${id}/seats/1/items/about`).query({ name: 'Klucz do skarbca królewskiego' }).expect(404);
      await http().get(`/api/campaigns/${id}/seats/1/items/about`).expect(400);
    });

    const lastTask = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;
    const lastSystem = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content;
    const look = () => {
      llm.interpret = { kind: 'GAME_ACTION', action: 'EXAMINE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
    };
    afterEach(() => {
      llm.aftermathPatch = {};
    });

    it('keeps the story\'s secrets out of the journal until someone at the table says them', async () => {
      look();
      llm.aftermathPatch = { journal: [{ seat: 'all', kind: 'clue', text: 'Serce pochodzi z Epoki Splotu.' }] };
      await say(1, { text: 'Oglądam stare kamienie' });
      expect((await state()).journal.map((j) => j.text)).not.toContain('Serce pochodzi z Epoki Splotu.');
      // Once the GM has said it out loud, the same clue is fair game.
      look();
      llm.narration.push('NARRATOR: Na kamieniu ktoś wyrył: tu bije Serce, zbudowane w Epoce Splotu.');
      await say(1, { text: 'Czytam napis na kamieniu' });
      llm.aftermathPatch = {};
      expect((await state()).journal.map((j) => j.text)).toContain('Serce pochodzi z Epoki Splotu.');
    });

    it('lets a person the GM invents join the cast: own voice and line, a portrait, a caption, a name once said', async () => {
      const starzec = { label: 'Starzec', name: null, role: 'Stary bywalec gospody', look: 'Siwy starzec z kubkiem przy ogniu.', portrait: 'an old grey man with a mug by the fire', gender: 'male' };
      llm.narration.push('NARRATOR: Przy ogniu siedzi starzec.\nStarzec: Siadaj, synu, i nie pytaj o Mirę.');
      llm.aftermathPatch = { extras: [starzec] };
      const rendered = images.rendered.length;
      look();
      await say(1, { text: 'Podchodzę do starca przy ogniu' });
      // Before he joined, his line was already his own: the label is not read aloud.
      const line = voice.spoken.find((v) => v.text.includes('Siadaj, synu'))!;
      expect(line.text).toBe('Siadaj, synu, i nie pytaj o Mirę.');
      let s = await state();
      expect(s.npcs.find((n) => n.id === 'x-starzec')).toMatchObject({ name: 'Starzec', caption: 'Bywalec', met: true });
      expect(s.npcsPresent).toContain('x-starzec');
      expect(s.voices['x-starzec']).toMatchObject({ voice: expect.stringMatching(/^piper:/) });
      // The portrait is painted beside the story, then the screens get it.
      await idle();
      expect(images.rendered.length).toBe(rendered + 1);
      expect(images.rendered.at(-1)).toContain('an old grey man with a mug by the fire');
      s = await state();
      expect(s.npcs.find((n) => n.id === 'x-starzec')!.portrait).toMatch(/^\/media\/storage\/campaigns\/.+\/extras\/x-starzec-\d+\.png$/);

      // Now in the cast, his label is his: his voice, not the narrator's.
      llm.narration.push('STARZEC: Wołaj mnie Vorn.');
      llm.aftermathPatch = { extras: [{ ...starzec, name: 'Vorn' }, { ...starzec, label: s.seats[0].hero!.name, name: s.seats[0].hero!.name }] };
      look();
      await say(1, { text: 'Jak się nazywasz?' });
      expect(voice.spoken.at(-1)).toMatchObject({ text: 'Wołaj mnie Vorn.', voice: s.voices['x-starzec'] });
      // He said his name: the table calls him by it, and the GM writes his lines under it. Heroes never join the cast.
      s = await state();
      expect(s.npcs.filter((n) => n.id.startsWith('x-'))).toEqual([expect.objectContaining({ id: 'x-starzec', name: 'Vorn' })]);
      llm.narration.push('VORN: Siadaj bliżej ognia.');
      llm.aftermathPatch = {};
      look();
      await say(1, { text: 'Siadam' });
      expect(voice.spoken.at(-1)).toMatchObject({ text: 'Siadaj bliżej ognia.', voice: s.voices['x-starzec'] });
      expect(lastSystem()).toContain('Vorn');
      llm.aftermathPatch = {};
    });

    it('drops a suggestion that calls someone by their file id instead of the name the table knows', async () => {
      llm.aftermathPatch = { suggestions1: ['Pytam Wita o klucz', 'Zapytać Gospodynię o klucz', 'Przyjrzeć się śladom na progu', 'Wyjąć wytrychy i sprawdzić zamki'] };
      look();
      await say(1, { text: 'Rozglądam się' });
      // Wit is the gravedigger's file id; the table calls him the gravedigger, or Vessit once he says it. An infinitive is said the way a player says it.
      expect((await state()).suggestions['1']).toEqual(['Pytam gospodynię o klucz', 'Przyglądam się śladom na progu', 'Wyjmuję wytrychy i sprawdzam zamki']);
      expect(firstPerson('Udać się do lasu')).toBe('Udaję się do lasu');
      expect(firstPerson('Przyjrzyj się księdze gości')).toBe('Przyglądam się księdze gości');
      expect(firstPerson('Przyglądać się reakcji chłopca')).toBe('Przyglądam się reakcji chłopca');
      expect(firstPerson('Wyjąć wytrychy i sprawdzić zamki')).toBe('Wyjmuję wytrychy i sprawdzam zamki');
      expect(firstPerson('Oglądam drzwi i czekam')).toBe('Oglądam drzwi i czekam');
      llm.aftermathPatch = {};
    });

    it('gives a role word to a cast member only where they are: elsewhere it is somebody new', async () => {
      const ds = app.get(DataSource);
      const [{ npcs_present: before }] = await ds.query(`SELECT npcs_present FROM campaigns WHERE id = $1`, [id]);
      const mira = (await state()).voices['mira'];
      await ds.query(`UPDATE campaigns SET npcs_present = '{}' WHERE id = $1`, [id]);
      llm.narration.push('GOSPODYNI: Czego tu szukasz?');
      look();
      await say(1, { text: 'Rozglądam się' });
      expect(voice.spoken.at(-1)).toMatchObject({ text: 'Czego tu szukasz?' });
      expect(voice.spoken.at(-1)!.voice).not.toEqual(mira);
      await ds.query(`UPDATE campaigns SET npcs_present = '{mira}' WHERE id = $1`, [id]);
      llm.narration.push('GOSPODYNI: Płacisz z góry.');
      look();
      await say(1, { text: 'Pytam o nocleg' });
      expect(voice.spoken.at(-1)).toMatchObject({ text: 'Płacisz z góry.', voice: mira });
      await ds.query(`UPDATE campaigns SET npcs_present = $2 WHERE id = $1`, [id, before]);
      llm.aftermathPatch = {};
    });

    it('adds a place the adventure does not have when the heroes get there, paints it, and goes back to it by name', async () => {
      const ds = app.get(DataSource);
      const [{ location_id: from, places: before }] = await ds.query(`SELECT location_id, places FROM campaigns WHERE id = $1`, [id]);
      const rendered = images.rendered.length;
      const gate = { name: 'Brama Kar Durn.', description: 'Wielkie kamienne wrota w zboczu góry.', mood: 'mróz i żar kuźni', picture: 'a huge stone gate carved into a mountain' };
      llm.interpret = { kind: 'GAME_ACTION', action: 'MOVE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.aftermathPatch = { moveTo: null, newPlace: [gate] };
      await say(1, { text: 'Idę do bramy' });
      let s = await state();
      expect(s.location).toMatchObject({ id: 'p-brama-kar-durn', name: 'Brama Kar Durn', mood: 'mróz i żar kuźni' });
      await idle();
      await new Promise((r) => setTimeout(r, 50));
      expect(images.rendered.length).toBe(rendered + 1);
      expect(images.rendered.at(-1)).toContain('a huge stone gate carved into a mountain');
      s = await state();
      expect(s.location!.image).toMatch(/^\/media\/storage\/campaigns\/.+\/scenes\/p-brama-kar-durn-\d+\.png$/);
      // The scribe may now move there and back by id, like to any place of the adventure.
      llm.interpret = { kind: 'GAME_ACTION', action: 'MOVE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.aftermathPatch = { moveTo: from, newPlace: [] };
      await say(1, { text: 'Wracam' });
      llm.interpret = { kind: 'GAME_ACTION', action: 'MOVE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.aftermathPatch = { moveTo: null, newPlace: [{ ...gate, name: 'brama kar durn' }] };
      await say(1, { text: 'Znowu do bramy' });
      expect((await state()).location!.id).toBe('p-brama-kar-durn');
      expect((await ds.query(`SELECT places FROM campaigns WHERE id = $1`, [id]))[0].places).toHaveLength(before.length + 1);
      llm.aftermathPatch = {};
      llm.interpret = { kind: 'GAME_ACTION', action: 'MOVE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.aftermathPatch = { moveTo: from };
      await say(1, { text: 'Wracam' });
      llm.aftermathPatch = {};
    });

    it('gives a newcomer a library voice nobody speaks with yet when the cast speaks with library voices', async () => {
      const ds = app.get(DataSource);
      const [{ voices: before }] = await ds.query(`SELECT voices FROM campaigns WHERE id = $1`, [id]);
      const lib = (n: number, gender: 'female' | 'male') => ({ id: `clone:lib-t${n}`, kind: 'library' as const, name: `T${n}`, deletable: false as const, gender, register: 'mid' as const });
      voice.library = [lib(1, 'male'), lib(2, 'male'), lib(3, 'female')];
      await ds.query(`UPDATE campaigns SET voices = voices || $2::jsonb WHERE id = $1`, [id, JSON.stringify({ mira: { voice: 'clone:lib-t1', speed: 1, pitch: 0, exaggeration: 0.5 } })]);
      llm.aftermathPatch = { extras: [{ label: 'Celnik', name: null, role: 'Celnik przy bramie', look: 'Krępy celnik w kolczudze.', portrait: 'a stocky guard in chainmail', gender: 'male' }] };
      look();
      await say(1, { text: 'Podchodzę do celnika' });
      // The only free male voice: Mira already speaks with the other one.
      expect((await state()).voices['x-celnik']).toMatchObject({ voice: 'clone:lib-t2', pitch: 0 });
      await idle();
      voice.library = [];
      llm.aftermathPatch = {};
      await ds.query(`UPDATE campaigns SET voices = $2::jsonb, extras = (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(extras) e WHERE e->>'id' <> 'x-celnik') WHERE id = $1`, [id, JSON.stringify(before)]);
    });

    it('gives the hero the player\'s own voice from a long enough recording, and the GM may give the hero a line in it', async () => {
      const ds = app.get(DataSource);
      const [{ voices: voicesBefore }] = await ds.query(`SELECT voices FROM campaigns WHERE id = $1`, [id]);
      const until = async (ok: () => boolean) => {
        for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
      };
      const speakUp = async (heard: string) => {
        voice.heard = heard;
        look();
        await http().post(`/api/campaigns/${id}/seats/1/say`).attach('audio', Buffer.from('fake-webm'), { filename: 'a.webm', contentType: 'audio/webm' }).expect(201);
        await idle();
      };
      // Earlier tests spoke into this seat's phone too: start from no recordings.
      rmSync(join(process.env.STORAGE_DIR!, 'voice-samples', id), { recursive: true, force: true });
      const made = voice.clones.length;
      // A few words add nothing to the reference.
      await speakUp('Pytam o drogę.');
      const long = 'Podchodzę do gospodyni i pytam ją grzecznie, ile kosztuje nocleg dla dwojga zmarzniętych wędrowców z gór.';
      // While the TV reads aloud, or right after it stopped, the phone heard the narrator too: such recordings are not kept.
      bus.tableSpeaking(id, true);
      await speakUp(long);
      bus.tableSpeaking(id, false);
      await speakUp(long);
      // A while of silence later the player speaks alone: one recording (about nine seconds) is not yet enough for a clone.
      (bus as unknown as { silentSince: Map<string, number> }).silentSince.set(id, Date.now() - 600_000);
      await speakUp(long);
      await new Promise((r) => setTimeout(r, 50));
      expect(voice.clones.length).toBe(made);
      // A second one makes about eighteen seconds: the first clone, from both joined.
      await speakUp(long);
      await until(() => voice.clones.length > made);
      expect(voice.clones.at(-1)!.name).toMatch(/^Głos gracza: /);
      expect(voice.cloneParts.at(-1)).toBe(2);
      const first = voice.clones.at(-1)!.id;
      let s = await state();
      expect(s.voices['seat:1']).toMatchObject({ voice: first });
      // At about twenty seconds it is made once more from everything, the old one goes, and then it stays.
      await speakUp(long);
      await until(() => voice.clones.at(-1)!.id !== first);
      await until(() => voice.removed.includes(first));
      expect(voice.cloneParts.at(-1)).toBe(3);
      const second = voice.clones.at(-1)!.id;
      s = await state();
      expect(s.voices['seat:1']).toMatchObject({ voice: second });
      await speakUp(long);
      await new Promise((r) => setTimeout(r, 50));
      expect(voice.clones.at(-1)!.id).toBe(second);

      // The GM gives back what the player said their hero asks: in the hero's (the player's) voice, under the hero's name.
      const hero = s.seats.find((x) => x.seatNo === 1)!.hero!;
      const other = s.seats.find((x) => x.seatNo === 2)!.hero!;
      look();
      // The other hero did not act: an answer the GM made up for them is dropped, their player speaks for them.
      llm.narration.push(`${hero.name.toUpperCase()}: Ile za nocleg?\nNARRATOR: Gospodyni wzrusza ramionami.\n${other.name.toUpperCase()}: To nie jest łódź, to żyje.\n${hero.name.toUpperCase()}: Powiedz mi szczerze, ile bierzesz.`);
      await say(1, { text: 'Pytam gospodynię o nocleg' });
      expect((await state()).transcript.some((t) => t.text === 'To nie jest łódź, to żyje.')).toBe(false);
      // The acting hero's line opens the answer; one the GM adds after the world has spoken is not the player's.
      expect((await state()).transcript.some((t) => t.text === 'Powiedz mi szczerze, ile bierzesz.')).toBe(false);
      // A long line the GM already said is not read again; a short one ("Co robicie?") may be.
      const echo = 'Gospodyni długo wzrusza ramionami i odwraca się do paleniska.';
      for (let i = 0; i < 2; i++) {
        look();
        llm.narration.push(`NARRATOR: ${echo}\nNARRATOR: Co robicie?`);
        await say(1, { text: 'Czekam' });
      }
      const told = (await state()).transcript.map((t) => t.text);
      expect(told.filter((t) => t === echo)).toHaveLength(1);
      expect(told.filter((t) => t === 'Co robicie?').length).toBeGreaterThanOrEqual(2);
      expect(llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content).toContain('Bohater, który w tej turze nie działał, nic nie mówi');
      // Without live clones (tests run as a table with one GPU) the hero's line takes the hero's own Piper stand-in, never the narrator's voice.
      const spoken = voice.spoken.find((v) => v.text === 'Ile za nocleg?')!;
      expect(spoken.voice.voice).toMatch(/^piper:/);
      expect(spoken.voice.voice).not.toBe(s.voices.narrator?.voice ?? 'piper:pl_PL-darkman-medium');
      const line = (await state()).transcript.find((t) => t.text === 'Ile za nocleg?')!;
      expect(line).toMatchObject({ speaker: 'seat:1', speakerName: hero.name });
      voice.heard = 'Próbuję przekonać Mirę, żeby powiedziała prawdę.';
      await ds.query(`UPDATE campaigns SET voices = $2 WHERE id = $1`, [id, JSON.stringify(voicesBefore)]);
      await ds.query(`UPDATE seats SET voice_sample = NULL WHERE campaign_id = $1`, [id]);
      rmSync(join(process.env.STORAGE_DIR!, 'voice-samples', id), { recursive: true, force: true });
      (bus as unknown as { silentSince: Map<string, number> }).silentSince.delete(id);
    });

    it('speaks each people in its own manner and sound: the GM writes it, the voice wears it', async () => {
      const ds = app.get(DataSource);
      const [{ npcs_present: before }] = await ds.query(`SELECT npcs_present FROM campaigns WHERE id = $1`, [id]);
      await ds.query(`UPDATE campaigns SET npcs_present = ARRAY['wit', 'mira'] WHERE id = $1`, [id]);
      look();
      llm.narration.push('WIT: Ssspokojnie. Zmarli nie uciekną.\nMIRA: Ja tam wolę żywych, płacą.');
      await say(1, { text: 'Pytam grabarza o groby' });
      expect(lastSystem()).toContain('Mowa: Cedzą słowa');
      expect(voice.spoken.at(-2)).toMatchObject({ text: 'Ssspokojnie. Zmarli nie uciekną.', color: 'hiss' });
      // A human sounds as she is.
      expect(voice.spoken.at(-1)).toMatchObject({ text: 'Ja tam wolę żywych, płacą.', color: undefined });
      await ds.query(`UPDATE campaigns SET npcs_present = $2 WHERE id = $1`, [id, before]);
    });

    it('a stranger stays a stranger until someone says the name: first name, then surname, each on its own line', async () => {
      const ds = app.get(DataSource);
      const [{ known_names: before }] = await ds.query(`SELECT known_names FROM campaigns WHERE id = $1`, [id]);
      await ds.query(`UPDATE campaigns SET known_names = '{}'::jsonb, npcs_present = ARRAY['mira'] WHERE id = $1`, [id]);
      const mira = async () => (await state()).npcs.find((n) => n.id === 'mira')!;
      expect(await mira()).toMatchObject({ name: 'Gospodyni', nameLines: ['Gospodyni', null] });
      // The scribe may not name her before anyone has.
      look();
      llm.aftermathPatch = { journal: [{ seat: 'all', kind: 'clue', text: 'Mirella Venn stawia kubki dla zmarłych.' }] };
      llm.narration.push('NARRATOR: Gospodyni stawia na ladzie pusty kubek.');
      await say(1, { text: 'Patrzę, co robi gospodyni' });
      expect(lastSystem()).toContain('Bohaterowie nie znają jeszcze: Mirella, Venn. W narracji nazywaj tę postać „gospodyni”');
      expect((await state()).journal.map((j) => j.text)).not.toContain('Mirella Venn stawia kubki dla zmarłych.');
      expect((await mira()).name).toBe('Gospodyni');
      // She gives her first name: her own line is already signed with it.
      look();
      llm.aftermathPatch = {};
      llm.narration.push('MIRA: Mirella jestem. Siadajcie, póki ogień jeszcze grzeje.');
      bus.events = [];
      await say(1, { text: 'Jak masz na imię, gospodyni?' });
      expect(bus.of<{ speakerName: string; text: string }>('narration.segment').find((x) => x.text.startsWith('Mirella jestem'))!.speakerName).toBe('Mirella');
      expect(await mira()).toMatchObject({ name: 'Mirella', nameLines: ['Mirella', null] });
      // A player who says the surname has found it out.
      look();
      llm.narration.push('NARRATOR: Gospodyni unosi brwi.');
      await say(1, { text: 'Pani Venn, w księdze stoi pani nazwisko' });
      expect(await mira()).toMatchObject({ name: 'Mirella Venn', nameLines: ['Mirella', 'Venn'] });
      await ds.query(`UPDATE campaigns SET known_names = $2 WHERE id = $1`, [id, JSON.stringify(before)]);
    });

    it('a story from before names were tracked learns them from everything said so far', async () => {
      const ds = app.get(DataSource);
      await ds.query(`INSERT INTO transcript_entries (campaign_id, turn_id, seq, speaker, speaker_name, text, channel) VALUES ($1, $2, 1, 'narrator', 'Narrator', 'Na szyldzie stoi: gospoda Venn.', 'play')`, [id, randomUUID()]);
      await ds.query(`UPDATE campaigns SET known_names = NULL WHERE id = $1`, [id]);
      await state();
      const [{ known_names }] = await ds.query(`SELECT known_names FROM campaigns WHERE id = $1`, [id]);
      expect(known_names.mira).toEqual({ given: true, family: true });
    });

    it('redraws the scene picture with what happened: a moment while the heroes stay, a lasting mark for good', async () => {
      const ds = app.get(DataSource);
      const art = app.get(SceneArtService);
      const here = (await state()).location!;
      const painted = here.image;
      images.edited = [];
      // Talk changes nothing on the picture.
      look();
      await say(1, { text: 'Rozglądam się spokojnie' });
      await art.idle(id);
      expect(images.edited).toEqual([]);
      // A moment: drawn from the painted background, shown while the heroes are here.
      look();
      llm.aftermathPatch = { picture: 'A pale hand rises from the snow in front of the heroes.' };
      await say(1, { text: 'Kopię w zaspie' });
      await art.idle(id);
      expect(images.edited).toEqual([{ instruction: 'A pale hand rises from the snow in front of the heroes.', bytes: expect.any(Number) }]);
      expect(images.edited[0]!.bytes).toBeGreaterThan(1000);
      const moment = (await state()).location!.image!;
      expect(moment).toMatch(new RegExp(`^/media/storage/campaigns/${id}/scenes/${here.id}-\\d+\\.png$`));
      // A lasting mark builds on the moment on screen and stays with the place.
      look();
      llm.aftermathPatch = { picture: 'A dead wolf lies on the ground.', placeChange: 'Na ziemi leży martwy wilk.' };
      await say(1, { text: 'Dobijam wilka' });
      await art.idle(id);
      expect(images.edited[1]!.bytes).toBe(5);
      const lasting = (await state()).location!.image!;
      expect(lasting).not.toBe(moment);
      const [{ scene_art }] = await ds.query(`SELECT scene_art FROM campaigns WHERE id = $1`, [id]);
      expect(scene_art.base[here.id]).toBe(lasting);
      // Leaving drops the moment; coming back shows the lasting picture.
      await art.left(id);
      expect((await state()).location!.image).toBe(lasting);
      await ds.query(`UPDATE campaigns SET scene_art = '{"base": {}, "now": null}'::jsonb, place_notes = '{}'::jsonb WHERE id = $1`, [id]);
      expect((await state()).location!.image).toBe(painted);
      // Two moments in a row: the second starts from the place again, not from the first one's picture.
      images.edited = [];
      look();
      llm.aftermathPatch = { picture: 'A raven lands on the fence.' };
      await say(1, { text: 'Patrzę na płot' });
      await art.idle(id);
      look();
      llm.aftermathPatch = { picture: 'The raven flies off into the fog.' };
      await say(1, { text: 'Klaszczę w dłonie' });
      await art.idle(id);
      expect(images.edited.map((e) => e.bytes)).toEqual([images.edited[0]!.bytes, images.edited[0]!.bytes]);
      await ds.query(`UPDATE campaigns SET scene_art = '{"base": {}, "now": null}'::jsonb WHERE id = $1`, [id]);
      llm.aftermathPatch = {};
    });

    it('turns a story milestone into experience for both heroes, but not twice in a row', async () => {
      bus.events = [];
      const before = (await state()).seats.map((s) => s.hero!.sheet.xp);
      look();
      llm.aftermathPatch = { milestone: 'Odkrycie zeszytu zapomnianych imion.' };
      await say(1, { text: 'Czytam zeszyt Wita' });
      let s = await state();
      expect(s.seats.map((x) => x.hero!.sheet.xp)).toEqual(before.map((x) => x + 1));
      expect(s.journal.at(-1)).toMatchObject({ kind: 'milestone', text: 'Odkrycie zeszytu zapomnianych imion' });
      llm.aftermathPatch = { milestone: 'Kolejne wielkie odkrycie' };
      await say(1, { text: 'Czytam dalej' });
      // The milestones stay in the GM's context as the spine of the story, apart from the journal's latest clues.
      expect(lastSystem()).toContain('## Najważniejsze wydarzenia kampanii\n- Odkrycie zeszytu zapomnianych imion');
      s = await state();
      expect(s.seats.map((x) => x.hero!.sheet.xp)).toEqual(before.map((x) => x + 1));
      // Past the gap, the same feat named again is still the same feat: no second milestone, no experience.
      const ds = app.get(DataSource);
      for (let i = 0; i < 4; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      const progress = app.get(ProgressService);
      expect(await progress.milestone(await session.load(id), randomUUID(), 'Odkrycie zapomnianych imion w zeszycie')).toBe(false);
      expect((await state()).seats.map((x) => x.hero!.sheet.xp)).toEqual(before.map((x) => x + 1));
    });

    it('gives each phone chips for its own hero, said in the first person', async () => {
      const [one, two] = (await state()).seats.map((x) => x.hero!.name);
      look();
      llm.aftermathPatch = { suggestions2: [`${two}, zapytaj Mirę o kubek`, `${two} pyta Wita o zeszyt`, 'Oglądam ślady na progu'] };
      await say(1, { text: 'Rozglądam się po izbie' });
      llm.aftermathPatch = {};
      const s = await state();
      expect(s.suggestions['2']).toEqual(['Oglądam ślady na progu']);
      const scribe = llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[0].content;
      expect(scribe).toContain(`suggestions1 (dla ${one}) i suggestions2 (dla ${two})`);
    });

    it('levels heroes up and tells the table', async () => {
      bus.events = [];
      const l = await session.load(id);
      const s0 = (await state()).seats[0].hero!;
      await app.get(ProgressService).award(l, s0.xpToNext!, 'test');
      const ups = bus.of<{ seatNo: number; level: number; hpGain: number; points: number }>('hero.levelup');
      expect(ups.find((u) => u.seatNo === 1)).toMatchObject({ level: 2, hpGain: 4 + Math.max(0, s0.sheet.attributes.end), points: 2 });
      const s1 = (await state()).seats[0].hero!;
      expect(s1.sheet.level).toBe(2);
      expect(s1.sheet.hpMax).toBe(s0.sheet.hpMax + 4 + Math.max(0, s0.sheet.attributes.end));
      expect(s1.sheet.attributes).toEqual(s0.sheet.attributes);
      expect(s1.points).toBe(2);
    });

    it('shows the great map of Eryndor under fog: only where this story happens', async () => {
      const map = (await state()).worldMap!;
      expect(map.places).toEqual([expect.objectContaining({ id: 'brzeziny', name: 'Bryndale', current: true })]);
      expect(map.regions.map((r) => r.id)).toEqual(['bor']);
      expect(map.levels[0].url).toBe('/media/content/worlds/eryndor/assets/map/eryndor-2048.webp');
      expect(map.tiles!.urls).toHaveLength(4);
      expect(map.tiles!.urls[3][2]).toBe('/media/content/worlds/eryndor/assets/map/eryndor-tile-3-2.webp');
    });

    it('serves the world wiki: public pages and the known map for everyone, secrets only for the GM', async () => {
      const lore = app.get(ContentService).world('eryndor').lore;
      const index = (await http().get('/api/wiki/eryndor').expect(200)).body as WikiIndex;
      expect(index.pages.length).toBeGreaterThan(20);
      expect(index.pages.map((p) => p.id)).not.toContain(lore.find((p) => p.access === 'gm')!.id);
      expect(index.pages.some((p) => p.kind === 'person')).toBe(false);
      // From the home screen the map holds every story of the world started here.
      expect(index.map!.places.map((p) => p.id)).toContain('brzeziny');
      // A page with a Game Master's block: the players get the page, never the block.
      const secretive = lore.find((p) => p.access !== 'gm' && p.body.includes(':::gm'))!;
      const secret = /^:::gm[^\n]*\n(.+)$/m.exec(secretive.body)![1]!.slice(0, 40);
      const page = (await http().get(`/api/wiki/eryndor/${secretive.id}`).expect(200)).body as WikiPageView;
      expect(page.blocks.length).toBeGreaterThan(0);
      expect(JSON.stringify(page)).not.toContain(secret);
      await http().get('/api/wiki/eryndor/nie-ma-takiej-strony').expect(404);
      await http().get(`/api/wiki/eryndor/${lore.find((p) => p.access === 'gm')!.id}`).expect(404);
    });

    it('adds the people and places this table has met to its wiki, and gives the GM the pages in play', async () => {
      const s = await state();
      const index = (await http().get(`/api/wiki/eryndor?campaign=${id}`).expect(200)).body as WikiIndex;
      const people = index.pages.filter((p) => p.kind === 'person').map((p) => p.id);
      expect(people).toEqual(expect.arrayContaining(s.npcs.filter((n) => n.met).map((n) => `postac-${n.id}`)));
      expect(people).not.toEqual(expect.arrayContaining(s.npcs.filter((n) => !n.met).map((n) => `postac-${n.id}`)));
      expect(index.pages.some((p) => p.id === `miejsce-${s.location!.id}`)).toBe(true);
      expect(index.map!.places).toEqual([expect.objectContaining({ id: 'brzeziny', current: true })]);
      const met = s.npcs.find((n) => n.met)!;
      const page = (await http().get(`/api/wiki/eryndor/postac-${met.id}?campaign=${id}`).expect(200)).body as WikiPageView;
      expect(page.title).toBe(met.name);
      // Without the campaign, nobody's people are in the wiki.
      await http().get(`/api/wiki/eryndor/postac-${met.id}`).expect(404);
      const ctx = await session.context(await session.load(id));
      expect(ctx.wiki.map((w) => w.title)).toContain('Bryndale');
      expect(contextBlock(ctx)).toContain('## Wiedza o świecie');
    });

    it('lets the player spend level points on the phone, and the GM hears what the hero is good at', async () => {
      const before = (await state()).seats[0].hero!;
      const skill = before.upgrades.find((u) => u.kind === 'train' && !u.blocked)!;
      await http().post(`/api/campaigns/${id}/seats/1/spend`).send({ kind: 'train', key: skill.key }).expect(204);
      let hero = (await state()).seats[0].hero!;
      expect(hero.sheet.trained).toContain(skill.key);
      expect(hero.points).toBe(1);
      // An attribute costs at least two: one point is not enough, and nothing is taken.
      const res = await http().post(`/api/campaigns/${id}/seats/1/spend`).send({ kind: 'attribute', key: 'per' }).expect(400);
      expect(res.body.message).toBe('Za mało punktów.');
      expect(hero.upgrades.find((u) => u.kind === 'attribute' && u.key === 'per')!.blocked).toBe('Za mało punktów.');
      await http().post(`/api/campaigns/${id}/seats/1/spend`).send({ kind: 'nonsense', key: 'per' }).expect(400);
      hero = (await state()).seats[0].hero!;
      expect(hero.points).toBe(1);
      await say(1, { text: 'Rozglądam się' });
      const gm = llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content;
      expect(gm).toMatch(new RegExp(`${hero.name} .*poziom 2.*Wyszkolony w: [^.]*`));
    });

    it('teaches a spell for points, casts it from the hero’s book, and drinks an elixir the scribe handed over', async () => {
      const ds = app.get(DataSource);
      const keep = llm.interpret;
      const book = app.get(ContentService).ruleset('d20-mythkeeper');
      let wenda = (await state()).seats[1].hero!;
      // The healer starts with her path's spells, all of her own school.
      expect(wenda.spells.length).toBeGreaterThan(0);
      expect(new Set(wenda.spells.map((x) => x.school))).toEqual(new Set(wenda.sheet.schools));
      await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{points}', '3') WHERE id = $1`, [wenda.id]);
      const learn = (await state()).seats[1].hero!.upgrades.find((u) => u.kind === 'spell' && !u.blocked)!;
      await http().post(`/api/campaigns/${id}/seats/2/spend`).send({ kind: 'spell', key: learn.key }).expect(204);
      wenda = (await state()).seats[1].hero!;
      expect(wenda.spells.map((x) => x.id)).toContain(learn.key);
      expect(wenda.spellBook.map((x) => x.id)).not.toContain(learn.key);
      expect(wenda.points).toBe(3 - learn.cost);

      const spell = wenda.spells.find((x) => x.id === learn.key)!;
      const strain = wenda.sheet.echoStrain;
      llm.interpret = { kind: 'GAME_ACTION', action: 'CAST_SPELL', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: spell.id, item: null, reason: '' };
      await say(2, { text: `Rzucam ${spell.name}` });
      expect(lastTask()).toContain(`„${spell.name}”`);
      expect(lastSystem()).toMatch(new RegExp(`Zna czary: [^.]*${spell.name}`));
      expect((await state()).seats[1].hero!.sheet.echoStrain).toBe(Math.min(wenda.sheet.echoMax, strain + spell.strain));

      const elixir = book.elixirs.find((e) => e.id !== 'mikstura-lecznicza' && !e.heal)!;
      llm.interpret = keep;
      llm.aftermathPatch = { elixirs: [{ seat: '2', id: elixir.id, count: 2 }, { seat: '2', id: 'nie-ma-takiego', count: 1 }] };
      await say(2, { text: 'Biorę flaszki od zielarza' });
      llm.aftermathPatch = {};
      expect((await state()).seats[1].hero!.items.find((i) => i.name === elixir.name)).toMatchObject({ kind: 'potion', detail: '×2', about: elixir.effect });
      expect(bus.of<{ text: string }>('private.message').map((m) => m.text)).toContainEqual(expect.stringContaining(`Do torby trafia: ${elixir.name} ×2`));
      llm.interpret = { kind: 'GAME_ACTION', action: 'USE_ITEM', target: null, skill: '', difficulty: 0, helped: false, risk: 0, spell: null, item: elixir.id, reason: '' };
      await say(2, { text: `Wypijam ${elixir.name}` });
      expect(lastTask()).toContain(`wypija eliksir „${elixir.name}” (zostało 1)`);
      expect((await state()).seats[1].hero!.items.find((i) => i.name === elixir.name)!.detail).toBe('×1');
      llm.interpret = keep;
    });

    it('pays for an elixir from the purse, and refuses the bottle when the coins run short', async () => {
      const ds = app.get(DataSource);
      const book = app.get(ContentService).ruleset('d20-mythkeeper');
      const elixir = book.elixirs.find((e) => e.price > 0 && e.id !== 'mikstura-lecznicza')!;
      const wenda = (await state()).seats[1].hero!;
      await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{coins}', $2::jsonb) WHERE id = $1`, [wenda.id, String(elixir.price + 3)]);
      const before = (await state()).seats[1].hero!.items.find((i) => i.name === elixir.name)?.detail ?? null;
      bus.events = [];
      llm.aftermathPatch = { elixirs: [{ seat: '2', id: elixir.id, count: 1 }], coins: [{ seat: '2', delta: -elixir.price, reason: 'zakup u zielarza' }] };
      await say(2, { text: `Kupuję ${elixir.name}` });
      let hero = (await state()).seats[1].hero!;
      expect(hero.sheet.coins).toBe(3);
      expect(hero.items.find((i) => i.name === elixir.name)!.detail).not.toBe(before);
      expect(bus.of<{ text: string }>('private.message').map((m) => m.text)).toContainEqual(expect.stringContaining(`Z sakiewki ubywa ${elixir.price} sk. Zostało 3 sk.`));
      // Too poor now: nothing is paid and no bottle appears.
      const count = hero.items.find((i) => i.name === elixir.name)!.detail;
      bus.events = [];
      await say(2, { text: `Kupuję jeszcze jeden ${elixir.name}` });
      llm.aftermathPatch = {};
      // The GM knew what the purse held when the hero asked.
      expect(lastSystem()).toContain('Sakiewka: 3 srebrnych koron.');
      hero = (await state()).seats[1].hero!;
      expect(hero.sheet.coins).toBe(3);
      expect(hero.items.find((i) => i.name === elixir.name)!.detail).toBe(count);
      expect(bus.of<{ text: string }>('private.message').map((m) => m.text)).toContainEqual(expect.stringContaining(`brakuje ${elixir.price - 3} sk`));
    });

    it('remembers what happened in a place and brings it back to the GM there', async () => {
      const here = (await state()).location!.id;
      llm.aftermathPatch = { journal: [{ seat: 'all', kind: 'clue', text: 'Pod progiem ktoś wydrapał znak trzech kręgów.' }], milestone: 'Odnalezienie znaku trzech kręgów' };
      await say(1, { text: 'Oglądam próg' });
      llm.aftermathPatch = {};
      const s = await state();
      expect(s.map!.places.find((p) => p.id === here)!.history).toEqual(expect.arrayContaining([{ kind: 'clue', text: 'Pod progiem ktoś wydrapał znak trzech kręgów.' }, { kind: 'milestone', text: 'Odnalezienie znaku trzech kręgów' }]));
      await say(1, { text: 'Rozglądam się' });
      expect(lastSystem()).toMatch(/Co bohaterowie już tu przeżyli[^\n]*znak trzech kręgów/);
      const wiki = (await http().get(`/api/wiki/${s.worldId}/miejsce-${here}?campaign=${id}`).expect(200)).body as WikiPageView;
      expect(JSON.stringify(wiki.blocks)).toContain('Co się tu wydarzyło');
    });

    it('a service to a faction raises the table\'s name with it, sours its foes, and the GM hears of it', async () => {
      bus.events = [];
      llm.aftermathPatch = { standing: [{ faction: 'zakon-bialej-latarni', delta: 2, reason: 'ocalili brata latarni' }, { faction: 'nie-ma-takich', delta: 2, reason: 'x' }] };
      await say(1, { text: 'Odprowadzamy rannego brata latarni do schroniska' });
      llm.aftermathPatch = {};
      const s = await state();
      const of = (fid: string) => s.standing.find((f) => f.id === fid);
      expect(of('zakon-bialej-latarni')).toMatchObject({ title: 'Zakon Białej Latarni', value: 2, label: 'życzliwi' });
      expect(of('gasiciele')).toMatchObject({ value: -1, label: 'chłodni' });
      expect(of('wolne-trakty')).toMatchObject({ value: 1 });
      expect(s.standing.find((f) => f.id === 'nie-ma-takich')).toBeUndefined();
      expect(bus.of<{ text: string }>('private.message').map((m) => m.text)).toContainEqual(expect.stringContaining('Zakon Białej Latarni: wasze imię znaczy tu więcej (życzliwi).'));
      await say(1, { text: 'Rozglądam się' });
      expect(lastSystem()).toContain('## Reputacja drużyny');
      expect(lastSystem()).toContain('Zakon Białej Latarni: życzliwi (+2)');
      expect(llm.calls.some((c) => c.kind === 'json' && c.messages[0].content.includes('zakon-bialej-latarni (Zakon Białej Latarni)'))).toBe(true);
    });

    it('keeps the day: the story starts on its own date, nights move it on, and the GM hears of the feast', async () => {
      let s = await state();
      expect(s.date).toMatchObject({ label: '26 Velmorn', full: '26 Velmorn 1013 r. po P.', feast: null, coming: { name: 'Noc Pustych Kubków', inDays: 4 } });
      expect(lastSystem()).toContain('Dziś 26 Velmorn 1013 r. po P.');
      expect(lastSystem()).toContain('Za 4 dni Noc Pustych Kubków');
      bus.events = [];
      llm.aftermathPatch = { daysPassed: 4 };
      await say(1, { text: 'Czekamy w gospodzie kilka dni, aż przestanie padać' });
      llm.aftermathPatch = {};
      s = await state();
      expect(s.date).toMatchObject({ label: '30 Velmorn', feast: { name: 'Noc Pustych Kubków' } });
      expect(bus.of('day.changed')).toEqual([{ label: '30 Velmorn 1013 r. po P.', feast: 'Noc Pustych Kubków' }]);
      await say(1, { text: 'Rozglądam się' });
      expect(lastSystem()).toContain('Dziś Noc Pustych Kubków');
    });

    it('closes a chapter only after enough play, then opens the next one', async () => {
      const ds = app.get(DataSource);
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{}')`, [id]);
      bus.events = [];
      look();
      llm.aftermathPatch = { chapterDone: true };
      await say(1, { text: 'Myślę, że wiemy już wszystko' });
      expect((await state()).chapter?.id).toBe('przybysze');
      for (let i = 0; i < 9; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      const xp = (await state()).seats[0].hero!.sheet.xp;
      await say(1, { text: 'Idziemy do sołtysa po nagrodę' });
      const s = await state();
      expect(s.chapter).toEqual({ id: 'zgaszone-okna', title: 'II. Zgaszone okna' });
      expect(s.journal.at(-1)).toMatchObject({ kind: 'chapter', text: 'II. Zgaszone okna' });
      // A heading, not knowledge: the GM and the scribe never see it among the clues.
      expect((await session.context(await session.load(id))).journal).not.toContain('II. Zgaszone okna');
      expect(s.seats[0].hero!.sheet.xp).toBe(xp + 2);
      expect(bus.of('chapter.started')).toEqual([{ number: 2, title: 'II. Zgaszone okna', goal: expect.any(String) }]);
      expect(voice.spoken.at(-1)!.text).toBe('Tu kończy się rozdział pierwszy. Rozdział drugi: Zgaszone okna.');
    });

    it('when the heroes run ahead of the plot, every chapter up to the one they reached closes at once', async () => {
      const ds = app.get(DataSource);
      const actions = (n: number) => Promise.all(Array.from({ length: n }, () => ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id])));
      await actions(10);
      let xp = (await state()).seats[0].hero!.sheet.xp;
      // A later chapter named without the current goal reached is a guess, not a fact: nothing closes.
      look();
      llm.aftermathPatch = { chapterAhead: 'ludzie-ktorzy-pamietaja' };
      await say(1, { text: 'Czuję, że koniec jest blisko' });
      expect((await state()).chapter?.id).toBe('zgaszone-okna');
      // The second look finds no event behind the claim: only the current chapter closes.
      llm.chapterCheck = { reached: false, evidence: '' };
      look();
      llm.aftermathPatch = { chapterDone: true, chapterAhead: 'ludzie-ktorzy-pamietaja' };
      await say(1, { text: 'Mam przeczucie, że wszystko się wyjaśni' });
      expect((await state()).chapter?.id).toBe('sciezka');
      const check = llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Sprawdzasz przebieg')).at(-1)!.messages[1].content;
      expect(check).toContain('Cel do sprawdzenia: ');
      await ds.query(`UPDATE campaigns SET chapter_id = 'zgaszone-okna' WHERE id = $1`, [id]);
      await actions(10);
      llm.chapterCheck = { reached: true, evidence: 'Bohaterowie wypowiedzieli imiona zapomnianych na placu.' };
      xp = (await state()).seats[0].hero!.sheet.xp;
      bus.events = [];
      look();
      llm.aftermathPatch = { chapterDone: true, chapterAhead: 'ludzie-ktorzy-pamietaja' };
      await say(1, { text: 'Wypowiadam imiona wszystkich zapomnianych' });
      const s = await state();
      expect(s.chapter?.id).toBe('ostatnie-swiatlo');
      expect(s.lastChapter).toBe(true);
      // Three chapters closed (II, III and IV): the shortcut pays like the long road.
      expect(s.seats[0].hero!.sheet.xp).toBe(xp + 3 * 2);
      expect(bus.of('chapter.started')).toEqual([{ number: 5, title: expect.stringMatching(/Ostatnie Światło/), goal: expect.any(String) }]);
      expect(voice.spoken.at(-1)!.text).toMatch(/^Tu kończy się rozdział drugi\. Rozdział piąty: /);
      const [ev] = await ds.query(`SELECT payload FROM game_events WHERE campaign_id = $1 AND type = 'chapter' ORDER BY id DESC LIMIT 1`, [id]);
      expect(ev.payload).toEqual({ done: 'ludzie-ktorzy-pamietaja', next: 'ostatnie-swiatlo', closed: ['zgaszone-okna', 'sciezka', 'ludzie-ktorzy-pamietaja'] });
      const scribe = llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[1].content;
      expect(scribe).toContain('Dalsze rozdziały: sciezka (cel:');
      // Two heroes: each suggestion is that hero's own deed, said the way the player would say it, not watching the other one.
      expect(llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[0].content).toContain('nie „obserwuję towarzysza” ani „słucham, co mówi drugi”');
      // Running ahead to the very end closes the story and leaves it standing on its last chapter.
      await ds.query(`UPDATE campaigns SET chapter_id = 'sciezka' WHERE id = $1`, [id]);
      await actions(10);
      look();
      llm.aftermathPatch = { chapterAhead: 'ostatnie-swiatlo' };
      const l = await session.load(id);
      expect(await app.get(ProgressService).chapterDone(l, randomUUID(), 'ostatnie-swiatlo')).toBe('end');
      expect((await state()).chapter?.id).toBe('ostatnie-swiatlo');
      await ds.query(`DELETE FROM game_events WHERE campaign_id = $1 AND type = 'chapter' AND payload->>'next' IS NULL`, [id]);
      await ds.query(`DELETE FROM journal_entries WHERE campaign_id = $1 AND text LIKE 'Koniec kampanii:%'`, [id]);
      // Back where the later tests expect the story to be.
      llm.aftermathPatch = {};
      await ds.query(`UPDATE campaigns SET chapter_id = 'zgaszone-okna' WHERE id = $1`, [id]);
    });

    it('a chapter that runs long tells the GM to steer towards its goal, and a chapter jumped into needs less play', async () => {
      const ds = app.get(DataSource);
      const actions = (n: number) => Promise.all(Array.from({ length: n }, () => ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id])));
      const gm = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages.map((m) => m.content).join('\n');
      const scribe = () => llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[1].content;
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{}')`, [id]);
      look();
      llm.aftermathPatch = {};
      await say(1, { text: 'Rozglądam się po izbie' });
      expect(gm()).not.toContain('Tempo:');
      expect(scribe()).not.toContain('trwa już długo');
      await actions(14);
      look();
      await say(1, { text: 'Rozglądam się jeszcze raz' });
      expect(gm()).toContain('Tempo: ten rozdział trwa już długo.');
      // Two heroes here; a hero alone is never given a companion the table does not have.
      expect(gm()).not.toContain('Gra jest solo');
      const ctx = await session.context(await session.load(id));
      expect(contextBlock({ ...ctx, heroes: ctx.heroes.slice(0, 1) })).toContain('nie ma towarzysza');
      expect(scribe()).toContain('Rozdział trwa już długo');
      // ...and the first chip for each hero becomes a deed or a road out, not one more question in the same room.
      expect(llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[0].content).toContain('Rozdział się dłuży: pierwsza propozycja ma być teraz czynem');
      // Landed here by running ahead: three actions are enough to close it.
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{"done":"przybysze","next":"zgaszone-okna","closed":["przybysze","x"]}')`, [id]);
      await actions(2);
      const progress = app.get(ProgressService);
      expect(await progress.chapterDone(await session.load(id), randomUUID())).toBeNull();
      await actions(1);
      expect(await progress.chapterDone(await session.load(id), randomUUID())).toBe('chapter');
      expect((await state()).chapter?.id).toBe('sciezka');
      // The last chapter ends the whole story: however long it runs, a discovery alone never closes it.
      await ds.query(`UPDATE campaigns SET chapter_id = 'ostatnie-swiatlo' WHERE id = $1`, [id]);
      await actions(14);
      look();
      await say(1, { text: 'Rozglądam się po raz ostatni' });
      expect(scribe()).toContain('To ostatni rozdział');
      expect(scribe()).not.toContain('Rozdział trwa już długo');
      await ds.query(`UPDATE campaigns SET chapter_id = 'zgaszone-okna' WHERE id = $1`, [id]);
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{}')`, [id]);
    });

    it('puts what a hero was given into their pack and takes out what they handed over, and the GM knows what they carry', async () => {
      const gear = async () => (await state()).seats[0].hero!.items.map((i) => i.name);
      look();
      llm.aftermathPatch = { items: [{ seat: '1', name: 'List od Vorna z pieczęcią twierdzy Kar Durn.', gone: false }] };
      await say(1, { text: 'Biorę list od Vorna' });
      expect(await gear()).toContain('List od Vorna z pieczęcią twierdzy Kar Durn');
      // The scribe sees what the hero already carries, so a second note is told apart from the first.
      expect(llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[1].content).toMatch(/Ekwipunek: [^\n]*:/);
      look();
      llm.aftermathPatch = {};
      await say(1, { text: 'Rozglądam się' });
      expect(llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages.map((m) => m.content).join('\n')).toContain('List od Vorna z pieczęcią twierdzy Kar Durn');
      look();
      llm.aftermathPatch = { items: [{ seat: '1', name: 'list od Vorna', gone: true }] };
      await say(1, { text: 'Oddaję list strażnikowi' });
      expect(await gear()).not.toContain('List od Vorna z pieczęcią twierdzy Kar Durn');
      // A thing taken from the other hero leaves the other's pack, though the scribe wrote down only the new owner; gear a hero started with is never taken that way.
      const gear2 = async () => (await state()).seats[1].hero!.items.map((i) => i.name);
      const start2 = (await gear2())[0];
      look();
      llm.aftermathPatch = { items: [{ seat: '2', name: 'Błękitny kryształ głosów', gone: false }] };
      await say(2, { text: 'Biorę kryształ' });
      look();
      llm.aftermathPatch = { items: [{ seat: '1', name: 'Błękitny kryształ głosów', gone: false }, { seat: '1', name: start2, gone: false }] };
      await say(1, { text: 'Wyrywam mu kryształ z ręki' });
      expect(await gear()).toContain('Błękitny kryształ głosów');
      expect(await gear2()).not.toContain('Błękitny kryształ głosów');
      expect(await gear2()).toContain(start2);
      llm.aftermathPatch = {};
    });

    it('keeps the heroes\' goals: new ones appear as the story reveals them, reached ones are struck out, the GM steers by the open ones', async () => {
      const gm = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages.map((m) => m.content).join('\n');
      const scribe = () => llm.calls.filter((c) => c.kind === 'json' && c.messages[0].content.startsWith('Jesteś skrybą')).at(-1)!.messages[1].content;
      const before = (await state()).goals.length;
      look();
      llm.aftermathPatch = { goals: [{ kind: 'main', text: 'Dowiedzieć się, kto gasi okna we wsi.' }], journal: [{ seat: 'all', kind: 'quest', text: 'Odnieść Mirze zgubiony kubek' }] };
      await say(1, { text: 'Pytam, co się dzieje we wsi' });
      let goals = (await state()).goals.slice(before);
      expect(goals).toEqual([
        expect.objectContaining({ kind: 'main', text: 'Dowiedzieć się, kto gasi okna we wsi', done: false, doneAt: null }),
        expect.objectContaining({ kind: 'side', text: 'Odnieść Mirze zgubiony kubek', done: false }),
      ]);
      const main = goals[0]!;
      // The same goal said again adds nothing; the GM and the scribe both see the open ones, the scribe with their numbers.
      look();
      llm.aftermathPatch = { goals: [{ kind: 'main', text: 'Dowiedzieć się, kto gasi okna we wsi' }] };
      await say(1, { text: 'Rozglądam się' });
      expect((await state()).goals.length).toBe(before + 2);
      expect(gm()).toContain('- Główny: Dowiedzieć się, kto gasi okna we wsi');
      look();
      llm.aftermathPatch = { goalsDone: [main.id] };
      await say(1, { text: 'Już wiem, kto gasi okna' });
      expect(scribe()).toContain(`${main.id}. [główny] Dowiedzieć się, kto gasi okna we wsi`);
      goals = (await state()).goals;
      // Open ones first, the reached one after them, with the time it was reached.
      expect(goals.at(-1)).toMatchObject({ id: main.id, done: true });
      expect(goals.at(-1)!.doneAt).not.toBeNull();
      expect(goals.findIndex((g) => g.done)).toBeGreaterThan(goals.findIndex((g) => !g.done));
      look();
      await say(1, { text: 'Rozglądam się znowu' });
      expect(gm()).not.toContain('Dowiedzieć się, kto gasi okna we wsi');
      llm.aftermathPatch = {};
    });

    it('skips a journal note that only rephrases one already there', async () => {
      const before = (await state()).journal.length;
      look();
      // Also: a file id is no name ("Wit"), and one entry a turn is enough.
      llm.aftermathPatch = { journal: [{ seat: 'all', kind: 'clue', text: 'Co wieczór gospodyni stawia pusty kubek.' }, { seat: 'all', kind: 'clue', text: 'Wit chowa łopatę.' }, { seat: 'all', kind: 'clue', text: 'Grabarz liczy imiona szeptem.' }, { seat: 'all', kind: 'note', text: 'Sołtys unika wzroku.' }] };
      await say(1, { text: 'Przyglądam się kubkom na ladzie' });
      const s = await state();
      expect(s.journal.slice(before).map((j) => j.text)).toEqual(['Grabarz liczy imiona szeptem.']);
    });

    it('the last chapter closes only once', async () => {
      const ds = app.get(DataSource);
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{"done":"finał","next":null}')`, [id]);
      for (let i = 0; i < 12; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      const l = await session.load(id);
      expect(await app.get(ProgressService).chapterDone(l, randomUUID())).toBeNull();
      await ds.query(`DELETE FROM game_events WHERE campaign_id = $1 AND type = 'chapter' AND payload->>'done' = 'finał'`, [id]);
    });

    it('folds new lines into the summary once enough have gathered, whatever the total', async () => {
      const ds = app.get(DataSource);
      const [{ max }] = await ds.query(`SELECT max(id) AS max FROM transcript_entries WHERE campaign_id = $1`, [id]);
      for (let i = 0; i < 24; i++) await ds.query(`INSERT INTO transcript_entries (campaign_id, turn_id, seq, speaker, speaker_name, text, channel) VALUES ($1, $2, 1, 'narrator', 'Narrator', 'Mgła.', 'play')`, [id, randomUUID()]);
      look();
      await say(1, { text: 'Rozglądam się' });
      const [fold] = await ds.query(`SELECT payload FROM game_events WHERE campaign_id = $1 AND type = 'summary' ORDER BY id DESC LIMIT 1`, [id]);
      expect(BigInt(fold.payload.upTo)).toBeGreaterThan(BigInt(max));
    });

    it('reminds the table what happened before', async () => {
      bus.events = [];
      await http().post(`/api/campaigns/${id}/recap`).expect(204);
      await idle();
      expect(lastTask()).toContain('NARRATOR: Poprzednio w Kronikach Eryndoru.');
      expect(bus.of('narration.segment').length).toBeGreaterThan(0);
    });

    it('after a break the table is told to recap; an automatic recap runs once', async () => {
      const ds = app.get(DataSource);
      expect((await state()).recapDue).toBe(false);
      await ds.query(`UPDATE transcript_entries SET created_at = created_at - interval '2 hours' WHERE campaign_id = $1`, [id]);
      await ds.query(`UPDATE game_events SET created_at = created_at - interval '3 hours' WHERE campaign_id = $1 AND type = 'recap'`, [id]);
      expect((await state()).recapDue).toBe(true);
      bus.events = [];
      await http().post(`/api/campaigns/${id}/recap?auto=1`).expect(204);
      await http().post(`/api/campaigns/${id}/recap?auto=1`).expect(204);
      await idle();
      expect(bus.of<{ thinking: boolean; label?: string }>('gm.thinking').filter((e) => e.thinking && e.label === 'Mistrz Gry przegląda kronikę')).toHaveLength(1);
      expect((await state()).recapDue).toBe(false);
    });

    it('ends the evening with a chronicle entry, a fresh summary and a hook', async () => {
      bus.events = [];
      await http().post(`/api/campaigns/${id}/session/end`).expect(204);
      await idle();
      const s = await state();
      expect(s.journal.at(-1)).toMatchObject({ kind: 'chronicle', text: 'Wilki u progu. Bohaterowie poszli do lasu i wrócili, choć nie wszyscy w jednym kawałku.' });
      expect(voice.spoken.at(-1)!.text).toBe('Na dziś to koniec. A w gospodzie ktoś postawił czwarty kubek.');
      expect(s.transcript.at(-1)).toMatchObject({ text: 'Na dziś to koniec. A w gospodzie ktoś postawił czwarty kubek.' });
      const [{ summary }] = await app.get(DataSource).query('SELECT summary FROM campaigns WHERE id = $1', [id]);
      // The evening is appended to the memory, never written over it.
      expect(summary).toMatch(/\n\nOpowiedz mi o tym więcej, wędrowcze\. Kim jesteś\?$/);
    });
  });

  it('lists campaigns with heroes', async () => {
    const res = await http().get('/api/campaigns').expect(200);
    expect(res.body[0]).toMatchObject({ id, phase: 'playing', heroes: [{ name: expect.any(String) }, { name: 'Wenda' }] });
  });

  describe('the end of the story and what comes after', () => {
    const lastSystem = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[0].content;
    const lastTask = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;

    it('closes the story by hand only in the last chapter', async () => {
      expect((await state()).lastChapter).toBe(false);
      await http().post(`/api/campaigns/${id}/finale`).expect(409);
      // Seat 2 may start the sequel before anyone else: a fresh campaign must not take the heroes of an unfinished one.
      await http().post('/api/campaigns').send({ packId: 'stypa-w-zatoce', sequelOf: id }).expect(409);
    });

    it('tells the epilogue once, with a fate for each hero and facts for the world', async () => {
      await app.get(DataSource).query(`UPDATE campaigns SET chapter_id = 'ostatnie-swiatlo' WHERE id = $1`, [id]);
      expect((await state()).lastChapter).toBe(true);
      bus.events = [];
      await http().post(`/api/campaigns/${id}/finale`).expect(204);
      await idle();
      const s = await state();
      const heroes = s.seats.map((x) => x.hero!.sheet.name);
      expect(s.finale).toEqual({ epilogue: 'Światło w Brzezinach zapłonęło znowu, a wilki odeszły w głąb boru.', fates: heroes.map((h) => ({ hero: h, text: `${h} odszedł z blizną i długiem u Miry.` })) });
      expect(s.lastChapter).toBe(false);
      expect(s.journal.at(-1)).toMatchObject({ kind: 'chronicle', text: 'Epilog. Światło w Brzezinach zapłonęło znowu, a wilki odeszły w głąb boru.' });
      expect(bus.of('campaign.completed')).toEqual([{ title: 'Ostatnie Światło', epilogue: expect.any(String), fates: s.finale!.fates }]);
      expect(voice.spoken.slice(-3).map((v) => v.text)).toEqual(['Epilog. Światło w Brzezinach zapłonęło znowu, a wilki odeszły w głąb boru.', ...s.finale!.fates.map((f) => f.text)]);
      const [{ finale }] = await app.get(DataSource).query('SELECT finale FROM campaigns WHERE id = $1', [id]);
      expect(finale.legacy).toEqual(['Mira z Brzezin pamięta, kto jej nie zapłacił.', 'Stary most na Czarnej runął.']);
      await http().post(`/api/campaigns/${id}/finale`).expect(409);
      const list = (await http().get('/api/campaigns').expect(200)).body as { id: string; completed: boolean; worldId: string }[];
      expect(list.find((c) => c.id === id)).toMatchObject({ completed: true, worldId: 'eryndor', sequelId: null });
      expect(s.recapDue).toBe(false);
    });

    it('after the epilogue the story waits for the table: speech is refused until the table stays', async () => {
      expect((await state()).lingering).toBe(false);
      await http().post(`/api/campaigns/${id}/seats/1/say`).send({ text: 'Idę jeszcze na plac' }).expect(409);
      // An open microphone is not told off: the line is just dropped.
      const res = await http().post(`/api/campaigns/${id}/seats/1/say`).send({ text: 'Idę jeszcze na plac', handsFree: '1' }).expect(201);
      expect(res.body).toEqual({ text: '', ignored: 'ended' });
      await http().post(`/api/campaigns/${id}/linger`).expect(204);
      expect((await state()).lingering).toBe(true);
    });

    it('a finished story stays finished: the model closing the chapter again changes nothing', async () => {
      const ds = app.get(DataSource);
      const before = await state();
      llm.interpret = { kind: 'GAME_ACTION', action: 'EXAMINE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      llm.aftermathPatch = { chapterDone: true, journal: [] };
      for (let i = 0; i < 12; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      bus.events = [];
      await say(1, { text: 'Patrzymy, jak wschodzi słońce' });
      const s = await state();
      expect(s.seats.map((x) => x.hero!.sheet.xp)).toEqual(before.seats.map((x) => x.hero!.sheet.xp));
      expect(s.journal).toHaveLength(before.journal.length);
      expect(bus.of('campaign.completed')).toEqual([]);
    });

    it('a long chapter the story has already left behind moves one chapter on, never further', async () => {
      const ds = app.get(DataSource);
      const l0 = await session.load(id);
      const [{ ev, jr }] = await ds.query(`SELECT (SELECT coalesce(max(id), 0) FROM game_events) AS ev, (SELECT coalesce(max(id), 0) FROM journal_entries) AS jr`);
      await ds.query(`UPDATE campaigns SET completed_at = NULL, finale = NULL, chapter_id = 'ludzie-ktorzy-pamietaja' WHERE id = $1`, [id]);
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{"done":"sciezka","next":"ludzie-ktorzy-pamietaja","closed":["sciezka"]}')`, [id]);
      const act = async (n: number) => {
        for (let i = 0; i < n; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      };
      await act(2);
      llm.interpret = { kind: 'GAME_ACTION', action: 'EXAMINE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      // The heroes are already under the well, the scribe names the last chapter, but the current one has barely begun: nothing moves on a guess.
      llm.aftermathPatch = { chapterDone: false, chapterAhead: 'ostatnie-swiatlo' };
      await say(1, { text: 'Schodzę po linie do studni' });
      expect((await state()).chapter?.id).toBe('ludzie-ktorzy-pamietaja');
      // Fourteen actions later the chapter has clearly been left behind: one step on, to the last chapter, and not a word of an ending.
      await act(12);
      llm.interpret = { kind: 'GAME_ACTION', action: 'EXAMINE', target: null, skill: '', difficulty: 0, helped: false, risk: 0, reason: '' };
      await say(1, { text: 'Idę korytarzem w stronę pomruku' });
      llm.aftermathPatch = {};
      const s = await state();
      expect(s.chapter?.id).toBe('ostatnie-swiatlo');
      expect(s.finale).toBeNull();
      // Back to the finished story the next tests expect.
      await ds.query(`DELETE FROM game_events WHERE campaign_id = $1 AND type = 'chapter' AND id > $2`, [id, ev]);
      await ds.query(`DELETE FROM journal_entries WHERE campaign_id = $1 AND kind = 'chapter' AND id > $2`, [id, jr]);
      await ds.query(`UPDATE campaigns SET completed_at = $2, finale = $3, chapter_id = $4 WHERE id = $1`, [id, l0.campaign.completedAt, JSON.stringify(l0.campaign.finale), l0.campaign.chapterId]);
    });

    it('the last chapter ends soon after its climax, but only when a second look finds the event', async () => {
      const ds = app.get(DataSource);
      const l0 = await session.load(id);
      await ds.query(`UPDATE campaigns SET completed_at = NULL, finale = NULL, chapter_id = 'ostatnie-swiatlo' WHERE id = $1`, [id]);
      await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'chapter', '{"done":"ludzie-ktorzy-pamietaja","next":"ostatnie-swiatlo","closed":["ludzie-ktorzy-pamietaja"]}')`, [id]);
      for (let i = 0; i < 3; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      // A last chapter that drags puts the choice on the table: the GM names the ways out and their price, the chips offer decisions, not more looking around.
      const ctx = { ...(await session.context(await session.load(id))), chapterActions: 20 };
      expect(contextBlock(ctx)).toContain('postaw bohaterów przed nią wprost');
      expect(aftermathMessages(ctx, '')[0].content).toContain('To ostatni rozdział: gdy bohaterowie stoją przed rozstrzygnięciem');
      expect(aftermathMessages({ ...ctx, chapterId: 'sciezka' }, '')[0].content).not.toContain('To ostatni rozdział: gdy bohaterowie');
      const progress = app.get(ProgressService);
      const asked: string[] = [];
      // No event behind the claim: three actions are not enough.
      expect(await progress.chapterDone(await session.load(id), randomUUID(), null, async (c) => (asked.push(c), false))).toBeNull();
      expect(asked).toEqual(['ostatnie-swiatlo']);
      // Without a second look at all, the full floor holds.
      expect(await progress.chapterDone(await session.load(id), randomUUID())).toBeNull();
      expect(await progress.chapterDone(await session.load(id), randomUUID(), null, async () => true)).toBe('end');
      // Back to the finished story the next tests expect.
      await ds.query(`DELETE FROM game_events WHERE campaign_id = $1 AND type = 'chapter' AND payload->>'next' IS NULL`, [id]);
      await ds.query(`DELETE FROM journal_entries WHERE campaign_id = $1 AND text LIKE 'Koniec kampanii:%' AND id = (SELECT max(id) FROM journal_entries WHERE campaign_id = $1)`, [id]);
      await ds.query(`UPDATE campaigns SET completed_at = $2, finale = $3, chapter_id = $4 WHERE id = $1`, [id, l0.campaign.completedAt, JSON.stringify(l0.campaign.finale), l0.campaign.chapterId]);
    });

    it('the model closing the last chapter ends the story with the epilogue', async () => {
      const ds = app.get(DataSource);
      // Back to an unfinished last chapter, as if the table had never closed it by hand.
      await ds.query(`UPDATE campaigns SET completed_at = NULL, finale = NULL WHERE id = $1`, [id]);
      for (let i = 0; i < 12; i++) await ds.query(`INSERT INTO game_events (campaign_id, type, payload) VALUES ($1, 'interpret', '{"kind":"GAME_ACTION"}')`, [id]);
      bus.events = [];
      // The end cannot be undone: a long chapter still needs the second look to find the climax, not just the scribe's word (the GM asking "will you light it?").
      llm.chapterCheck = { reached: false, evidence: '' };
      llm.aftermathPatch = { chapterDone: true };
      await say(1, { text: 'Zastanawiamy się, czy zapalić latarnię' });
      expect(bus.of('campaign.completed')).toHaveLength(0);
      expect((await state()).finale).toBeNull();
      llm.chapterCheck = { reached: true, evidence: 'Bohaterowie wypowiedzieli imiona zapomnianych na placu.' };
      await say(1, { text: 'Zapalamy latarnię i czekamy na świt' });
      llm.aftermathPatch = {};
      const s = await state();
      expect(bus.of('campaign.completed')).toHaveLength(1);
      expect(s.finale?.epilogue).toBe('Światło w Brzezinach zapłonęło znowu, a wilki odeszły w głąb boru.');
      expect(s.journal.at(-1)).toMatchObject({ text: expect.stringMatching(/^Epilog\./) });
      expect(s.journal.at(-2)).toMatchObject({ kind: 'milestone', text: 'Koniec kampanii: Ostatnie Światło' });
    });

    it('lets the same heroes go on in another story of the world, rested, and the world remembers', async () => {
      const ds = app.get(DataSource);
      const prev = id;
      const old = await state();
      // A finished story shows the road to each other one.
      expect(old.journeys['stypa-w-zatoce']).toEqual({ days: expect.any(Number), via: expect.arrayContaining(['Sylvennar', 'Kaelstrand']) });
      expect(old.journeys['ostatnie-swiatlo']).toBeUndefined();
      await ds.query(`UPDATE characters SET sheet = jsonb_set(sheet, '{hp}', '1') WHERE id = $1`, [old.seats[0].hero!.id]);
      // The first hero speaks with the player's cloned voice.
      const cloned = { voice: 'clone:wedrowiec', speed: 1, pitch: 0, exaggeration: 0.5 };
      await ds.query(`UPDATE campaigns SET voices = voices || jsonb_build_object('seat:1', $2::jsonb) WHERE id = $1`, [prev, JSON.stringify(cloned)]);
      await ds.query(`UPDATE seats SET voice_sample = '{"cloneId": "clone:wedrowiec", "chars": 120}' WHERE campaign_id = $1 AND seat_no = 1`, [prev]);
      bus.events = [];
      const next = (await http().post('/api/campaigns').send({ packId: 'stypa-w-zatoce', sequelOf: prev }).expect(201)).body.id as string;
      // The voice goes on with the hero.
      expect((await http().get(`/api/campaigns/${next}`).expect(200)).body.voices['seat:1']).toEqual(cloned);
      const [{ voice_sample: carried }] = await ds.query(`SELECT voice_sample FROM seats WHERE campaign_id = $1 AND seat_no = 1`, [next]);
      expect(carried).toEqual({ cloneId: 'clone:wedrowiec', chars: 120 });
      expect(bus.of('campaign.sequel')).toEqual([{ id: next }]);
      id = next;
      let s = await state();
      expect(s.phase).toBe('lobby');
      expect(s.seats.map((x) => [x.playerName, x.hero?.sheet.name])).toEqual(old.seats.map((x) => [x.playerName, x.hero!.sheet.name]));
      expect(s.seats[0].hero!.sheet.hp).toBe(s.seats[0].hero!.sheet.hpMax);
      expect(s.seats[0].hero!.sheet.level).toBe(old.seats[0].hero!.sheet.level);
      expect(s.legacy).toEqual([
        { campaignId: prev, packId: 'ostatnie-swiatlo', heroes: old.seats.map((x) => x.hero!.sheet.name), title: 'Ostatnie Światło', epilogue: old.finale!.epilogue, facts: ['Mira z Brzezin pamięta, kto jej nie zapłacił.', 'Stary most na Czarnej runął.'], journey: { from: 'brzeziny', to: 'zatoka-cichych', days: old.journeys['stypa-w-zatoce']!.days, regions: expect.arrayContaining(['bor', 'wybrzeze']) } },
      ]);
      // The road took days, and this story waits for its season: the next 12 Nerisel after the heroes arrive.
      expect(s.date).toMatchObject({ label: '12 Nerisel', full: '12 Nerisel 1014 r. po P.' });
      // The great map remembers the road: Brzeziny from the story before, the bay where this one happens.
      expect(s.worldMap!.places.map((p) => [p.id, p.current])).toEqual([['brzeziny', false], ['zatoka-cichych', true]]);
      // One way on: a second sequel of the same story is refused, and the old story is closed for good, even though the table had stayed in it.
      await http().post('/api/campaigns').send({ packId: 'stypa-w-zatoce', sequelOf: prev }).expect(409);
      const before = (await http().get(`/api/campaigns/${prev}`).expect(200)).body as CampaignState;
      expect(before.sequelId).toBe(next);
      await http().post(`/api/campaigns/${prev}/seats/1/say`).send({ text: 'Zostaję w Brzezinach' }).expect(409);
      await http().post(`/api/campaigns/${prev}/linger`).expect(409);
      const list = (await http().get('/api/campaigns').expect(200)).body as { id: string; sequelId: string | null }[];
      expect(list.find((c) => c.id === prev)!.sequelId).toBe(next);
      expect(s.voices.narrator).toEqual(old.voices.narrator);
      expect(s.tone).toEqual(old.tone);
      // No creator: both heroes are ready, so the story goes straight to what binds them in this one.
      await http().post(`/api/campaigns/${id}/start`).expect(204);
      await idle();
      s = await state();
      expect(s.phase).toBe('bond');
      expect(s.seats.every((x) => x.creator === null)).toBe(true);
      await say(1, { option: 'surprise' });
      s = await state();
      expect(s.phase).toBe('playing');
      expect(lastSystem()).toContain('## Dawne dzieje bohaterów (świat to pamięta)');
      expect(lastSystem()).toMatch(/„Ostatnie Światło” \(przeżyli: [^)]+\): Światło w Brzezinach zapłonęło znowu/);
      expect(lastSystem()).toContain('Stary most na Czarnej runął.');
      expect(lastTask()).toContain(`${s.seats.map((x) => x.hero!.sheet.name).join(' i ')} wracają po przygodzie „Ostatnie Światło”`);
      // The road comes first: a short scene on the way, from what the wiki says of the lands crossed.
      expect(lastTask()).toContain(`bohaterowie przebyli drogę z Bryndale do Selvareth: około ${old.journeys['stypa-w-zatoce']!.days} dni przez`);
      expect(lastTask()).toMatch(/Krainy po drodze: [^]*Kaelstrand/);
    });


    it('keeps the players\' cloned voices when a story is deleted: they belong to the heroes', async () => {
      const ds = app.get(DataSource);
      const gone = (await http().post('/api/campaigns').send({ packId: 'ostatnie-swiatlo' }).expect(201)).body.id as string;
      await ds.query(`UPDATE seats SET voice_sample = '{"cloneId": "clone:tylko-tu", "chars": 90}' WHERE campaign_id = $1 AND seat_no = 1`, [gone]);
      await http().delete(`/api/campaigns/${gone}`).expect(204);
      expect(voice.removed).not.toContain('clone:tylko-tu');
    });
    it('refuses a sequel in another world or of a campaign that does not exist', async () => {
      await http().post('/api/campaigns').send({ packId: 'stypa-w-zatoce', sequelOf: '00000000-0000-4000-8000-000000000000' }).expect(400);
      await http().post('/api/campaigns').send({ packId: 'stypa-w-zatoce', sequelOf: 'nie-uuid' }).expect(400);
    });
  });

  describe('a player who sits down at a story under way', () => {
    const lastTask = () => llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content;

    it('makes a hero on the phone while the story goes on, then walks into the scene with the party\'s experience', async () => {
      id = (await http().post('/api/campaigns').send({ packId: 'ostatnie-swiatlo' }).expect(201)).body.id;
      await http().post(`/api/campaigns/${id}/seats/1/join`).send({ playerName: 'Borys' }).expect(204);
      await http().post(`/api/campaigns/${id}/start`).expect(204);
      await idle();
      llm.extract.push({ name: 'Borys', concept: 'Flisak bez tratwy.', pronouns: 'on' });
      await say(1, { option: 'surprise' });
      llm.extract.push({ archetype: 'straznik' });
      await say(1, { option: 'surprise' });
      await say(1, { option: 'durn' });
      await say(1, { option: 'str' });
      llm.extract.push({ appearance: 'Mokry kożuch', fear: 'Głębokiej wody' });
      await say(1, { text: 'Mokry kożuch, boi się głębokiej wody' });
      await say(1, { option: 'yes' });
      await say(1, { option: 'ready' });
      let s = await state();
      expect(s.phase).toBe('playing');
      await app.get(ProgressService).award(await session.load(id), 12, 'test');
      const seasoned = (await state()).seats[0].hero!.sheet;
      expect(seasoned.level).toBeGreaterThan(1);

      // Wenda's player scans the code an hour in: her phone gets the creator, the table keeps her place, and nothing she says reaches the story yet.
      await http().post(`/api/campaigns/${id}/seats/2/join`).send({ playerName: 'Wenda' }).expect(204);
      await idle();
      s = await state();
      expect(s.phase).toBe('playing');
      expect(s.seats[1]).toMatchObject({ playerName: 'Wenda', hero: null, creator: expect.objectContaining({ stage: 'concept' }) });
      const streams = llm.calls.filter((c) => c.kind === 'stream').length;
      llm.extract.push({ name: 'Wenda', concept: 'Zielarka z długami.', pronouns: 'ona' });
      await say(2, { option: 'surprise' });
      expect(llm.calls.filter((c) => c.kind === 'stream').length).toBe(streams);
      expect((await state()).seats[1].creator!.stage).toBe('archetype');
      // "Repeat" on the table replays the story, not the creator's last question to her.
      bus.events = [];
      await http().post(`/api/campaigns/${id}/replay`).expect(204);
      const replayed = bus.of<NarrationSegmentEvent>('narration.segment').map((e) => e.text);
      expect(replayed.length).toBeGreaterThan(0);
      expect(replayed).not.toContain((await state()).seats[1].creator!.say);
      llm.extract.push({ archetype: 'uzdrowiciel' });
      await say(2, { option: 'surprise' });
      await say(2, { option: 'sylvar' });
      await say(2, { option: 'per' });
      llm.extract.push({ appearance: 'Wianek z suszonych ziół', fear: 'Ognia' });
      await say(2, { text: 'Ma wianek z ziół i boi się ognia' });
      llm.narration.push('NARRATOR: Drzwi gospody skrzypią i do środka wchodzi zielarka z wiankiem.\nMIRA: Siadaj, dziecko, Borys i tak nie płaci.');
      await say(2, { option: 'yes' });
      // Made but not ready yet: she does not walk into the story before her player says so.
      expect(llm.calls.filter((c) => c.kind === 'stream').length).toBe(streams);
      await say(2, { option: 'ready' });
      s = await state();
      const wenda = s.seats[1].hero!;
      expect(wenda.name).toBe('Wenda');
      // She starts as seasoned as Borys, so the party stays one party.
      expect(wenda.sheet.xp).toBe(seasoned.xp);
      expect(wenda.sheet.level).toBe(seasoned.level);
      expect(lastTask()).toContain('do opowieści dołącza nowy bohater, Wenda (Zielarka z długami.; Wianek z suszonych ziół)');
      expect(lastTask()).toContain('Niech spotka Borys');
      expect(lastTask()).toContain('Bohaterowie graczy nie mówią w twoich liniach, nowy też nie');
      expect(s.transcript.at(-1)).toMatchObject({ speaker: 'mira', text: 'Siadaj, dziecko, Borys i tak nie płaci.' });
      // From now on she plays like everyone else.
      await say(2, { text: 'Pytam Mirę o latarnię' });
      expect(llm.calls.filter((c) => c.kind === 'stream').at(-1)!.messages[1].content).toContain('Wenda');
    });
  });
});
