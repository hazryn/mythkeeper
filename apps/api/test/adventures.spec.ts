import { CONTENT_SANDBOX } from './content-sandbox';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadLibrary, type AdventureJobView, type AdventureOptions, type CampaignPackSummary } from '@mythkeeper/engine';
import type { z } from 'zod';
import { AppModule } from '../src/app.module';
import { Broadcaster } from '../src/game/broadcaster.service';
import { ImagesService } from '../src/images/images.service';
import { LlmError, OllamaService, type ChatMessage, type ChatOptions } from '../src/llm/ollama.service';
import { VoiceClient } from '../src/voice/voice.client';
import {
  adventureCastSchema,
  adventureChaptersSchema,
  adventureConceptSchema,
  adventureFramingSchema,
  adventureLocationsSchema,
  adventureNpcSchema,
} from '../src/llm/adventure-prompts';
import { chapterTitle, locationsOf, noEmDash, slugId, startDateIn, voiceFor } from '../src/game/adventure-pack';
import { gatherLore, placeOf } from '../src/game/adventure-lore';
import { FakeImages, FakeLlm, FakeVoice, RecordingBroadcaster } from './fakes';

const EM = '\u2014';
const CAMPAIGNS = join(CONTENT_SANDBOX, 'worlds', 'eryndor', 'campaigns');

const npc = (given: string, family: string, gender: 'female' | 'male', stranger: string, people = 'czlowiek') => ({ given, family, stranger, people, gender, role: `Rola ${given}`, part: `${given} wie więcej, niż mówi.` });

/** The GM model writing an adventure: one scripted answer per step, a gate to hold the first step, a switch to break the chapters. */
class AdventureLlm extends FakeLlm {
  steps: string[] = [];
  castCalls = 0;
  failChapters = false;
  private gate: Promise<void> | null = null;
  private open: () => void = () => undefined;

  hold(): void {
    this.gate = new Promise((r) => (this.open = r));
  }
  release(): void {
    this.gate = null;
    this.open();
  }

  override async json<T>(schema: z.ZodType<T>, messages: ChatMessage[], opts: ChatOptions = {}): Promise<T> {
    const s = schema as unknown;
    const answer = (step: string, value: unknown) => {
      this.steps.push(step);
      this.calls.push({ kind: 'json', messages });
      return value as T;
    };
    if (s === adventureConceptSchema) {
      if (this.gate) await this.gate;
      return answer('concept', {
        title: 'Dzwony nad Septarą',
        tagline: `Na wyspie bije dzwon ${EM} choć dzwonów nie ma od stu lat.`,
        premise: 'Rybacy z Selvareth słyszą nocą dzwony z opuszczonej wyspy Septara. Ktoś wiosłuje tam co noc, a rano wraca bez głosu. Bohaterowie płyną na wyspę z przewoźnikiem, który bierze podwójnie za powrót.',
        truth: 'Pod świątynią leży siódmy dzwon, w którym Echo zamknęło głosy topielców. Kapłanka sprzed Pęknięcia wciąż w nim śpiewa.',
        chapterGoals: ['Dopłynąć i znaleźć źródło dzwonienia.', 'Przetrwać noc, w której dzwony biorą głosy.', 'Zdecydować, czy zbić siódmy dzwon.'],
        drawsOn: ['wyspa-siedmiu-dzwonow', 'nie-ma-takiej-strony'],
        month: 'hrimmar',
        day: 12,
      });
    }
    if (s === adventureCastSchema) {
      this.castCalls++;
      // The first cast has a Polish name; the step is asked again.
      const first = this.castCalls === 1 ? npc('Bogumił', 'Wąs', 'male', 'Przewoźnik') : npc('Corwen', 'Hale', 'male', 'Przewoźnik');
      return answer('cast', { npcs: [first, npc('Ysolde', 'Marrow', 'female', 'Kapłanka', 'selkar'), npc('Tamsin', '', 'female', 'Dziewczyna z sieciami'), npc('Orrik', 'Vane', 'male', 'Stary dzwonnik', 'krasnolud')] });
    }
    if (s === adventureNpcSchema) {
      return answer('npc', {
        aliases: ['przewoźnik'],
        appearance: `Wysoki, zgarbiony ${EM} z rękami jak wiosła.`,
        personality: 'Chciwy, ale tchórzliwy w nocy.',
        humor: 'Liczy za wszystko. „Powrót płatny z góry, bo z wyspy mało kto płaci.”',
        knows: ['Dzwony biją o północy.'],
        secrets: ['Sam stracił głos na jedną noc.'],
        attitude: 1,
        register: 'low',
        portraitPrompt: 'portrait of a weathered ferryman with oar-like hands, sea fog behind him',
      });
    }
    if (s === adventureLocationsSchema) {
      return answer('locations', {
        locations: [
          { key: 'przystan', name: 'Przystań w Selvareth', description: 'Drewniany pomost, mokre sieci, mgła nad wodą i łodzie trące o pale.', mood: 'cisza', timeOfDay: 'zmierzch', weather: 'mgła', features: ['łodzie', 'sieci'], exits: ['swiatynia'], threats: ['topielec', 'smok'], ambience: 'sea-night', music: 'jazz', safe: true, hidden: false, imagePrompt: 'a foggy wooden pier at dusk with fishing boats' },
          { key: 'swiatynia', name: 'Świątynia Siedmiu Dzwonów', description: 'Ruiny świątyni na skale, sześć pustych wnęk po dzwonach i jedna zamurowana.', mood: 'groza', timeOfDay: 'noc', weather: 'wiatr', features: ['wnęki', 'ołtarz'], exits: ['Przystań w Selvareth', 'nigdzie'], threats: [], ambience: 'silence', music: 'dread', safe: false, hidden: false, imagePrompt: 'ruined temple on a sea rock with empty bell niches' },
          { key: 'krypta', name: 'Krypta Dzwonu', description: 'Zalana krypta pod świątynią, w której wisi siódmy dzwon i śpiewa cicho.', mood: 'zimno', timeOfDay: 'noc', weather: '', features: ['siódmy dzwon'], exits: [], threats: ['topielec'], ambience: 'undercroft', music: 'dread', safe: false, hidden: true, imagePrompt: 'a flooded crypt with a single great bronze bell' },
        ],
        start: 'przystan',
      });
    }
    if (s === adventureChaptersSchema) {
      if (this.failChapters) throw new LlmError('model did not return valid JSON: chapters');
      const ch = (title: string) => ({ title, goal: `Cel rozdziału ${title}, z humorem i grozą.`, objective: `Dokończ sprawę: ${title}`, beats: ['Corwen liczy monety.', 'Dzwon bije sam.'], secrets: ['Ysolde wie, gdzie jest dzwon.'] });
      return answer('chapters', { chapters: [ch('I. Przeprawa'), ch('Noc dzwonów'), ch('3) Siódmy dzwon')] });
    }
    if (s === adventureFramingSchema) {
      return answer('framing', {
        description: 'Jednostrzał na jeden wieczór. Wyspa dzwonów, chciwy przewoźnik i kapłanka, która śpiewa od tysiąca lat.',
        opening: 'Bohaterowie stoją na przystani w mgle. Opisz zapach ryb i ciszę. Corwen podaje cenę za przeprawę. Potem zapytaj bohaterów, co robią.',
        bondQuestion: 'Co was łączy i po co płyniecie na wyspę, z której nikt nie wraca z głosem?',
        gmSecrets: ['Siódmy dzwon trzyma głosy topielców.', 'Zbicie dzwonu uwalnia głosy, ale ucisza Ysolde na zawsze.', 'Corwen sprzedał kiedyś głos córki.'],
        startNpcs: ['Corwen Hale', 'tamsin', 'ktos-obcy'],
        coverPrompt: 'a lonely island with a ruined bell temple in sea fog at night',
      });
    }
    return super.json(schema, messages, opts);
  }
}

class PaintingImages extends FakeImages {
  hasRemote = true;
  sizes: string[] = [];
  override async render(prompt: string, width = 832, height = 1040): Promise<Buffer> {
    this.sizes.push(`${width}x${height}`);
    return super.render(prompt);
  }
}

describe('new adventures written from the wiki (API, fake AI, content sandbox)', () => {
  let app: INestApplication;
  let llm: AdventureLlm;
  let images: PaintingImages;
  const http = () => request(app.getHttpServer());
  const finished = async (): Promise<AdventureJobView> => {
    for (let i = 0; i < 500; i++) {
      const { job } = (await http().get('/api/adventures/job').expect(200)).body as { job: AdventureJobView };
      if (job.status !== 'running') return job;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('the adventure never finished');
  };
  const packs = async () => (await http().get('/api/content/campaigns').expect(200)).body as CampaignPackSummary[];

  beforeAll(async () => {
    llm = new AdventureLlm();
    images = new PaintingImages();
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(OllamaService)
      .useValue(llm)
      .overrideProvider(VoiceClient)
      .useValue(new FakeVoice())
      .overrideProvider(ImagesService)
      .useValue(images)
      .overrideProvider(Broadcaster)
      .useValue(new RecordingBroadcaster())
      .compile();
    app = mod.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('offers every place of the great map, unfogged, with the stories already there', async () => {
    const o = (await http().get('/api/adventures/options').expect(200)).body as AdventureOptions;
    expect(o.worldId).toBe('eryndor');
    expect(o.places.length).toBeGreaterThan(10);
    expect(o.map!.places).toHaveLength(o.places.length);
    expect(o.places.find((p) => p.id === 'zdechly-kon')).toMatchObject({ name: 'Dun Morvah', regionName: 'Varkhen', stories: 1 });
    expect(o.map!.levels[0]!.url).toContain('/media/content/worlds/eryndor/');
  });

  it('validates the request', async () => {
    await http().post('/api/adventures').send({ place: 'atlantyda' }).expect(400);
    await http().post('/api/adventures').send({ place: 'Nie Slug' }).expect(400);
    await http().post('/api/adventures').send({ place: 'nareth', idea: 'x'.repeat(301) }).expect(400);
    expect((await http().get('/api/adventures/job').expect(200)).body).toEqual({ job: null });
  });

  it('writes, paints and shelves a whole pack the loader accepts, and refuses a second job meanwhile', async () => {
    llm.hold();
    const { jobId } = (await http().post('/api/adventures').send({ place: 'wyspa-siedmiu-dzwonow', idea: `Dzwony ${EM} które biją same` }).expect(202)).body as { jobId: string };
    const running = (await http().get('/api/adventures/job').expect(200)).body.job as AdventureJobView;
    expect(running).toMatchObject({ id: jobId, status: 'running', stage: 'concept', place: { id: 'wyspa-siedmiu-dzwonow', name: 'Septara', region: 'Kaelstrand' }, idea: 'Dzwony, które biją same' });
    const refused = await http().post('/api/adventures').send({ place: null }).expect(409);
    expect(refused.body.message).toContain('już pisze');
    llm.release();

    const job = await finished();
    expect(job).toMatchObject({ status: 'done', stage: 'done', packId: 'dzwony-nad-septara', title: 'Dzwony nad Septarą', error: null });
    expect(llm.steps.filter((s) => s === 'cast')).toHaveLength(2);
    expect(llm.steps.filter((s) => s === 'npc')).toHaveLength(4);

    // In the library, marked as written by the GM.
    const listed = (await packs()).find((p) => p.id === 'dzwony-nad-septara');
    expect(listed).toMatchObject({ generated: true, title: 'Dzwony nad Septarą', cover: '/media/content/worlds/eryndor/campaigns/dzwony-nad-septara/assets/cover.png' });
    expect((await packs()).find((p) => p.id === 'ostatnie-swiatlo')?.generated).toBe(false);

    // The whole content, read again from disk as at start-up, accepts it.
    const camp = loadLibrary(CONTENT_SANDBOX).campaigns.get('dzwony-nad-septara')!;
    expect(camp.pack).toMatchObject({ generated: true, worldPlace: 'wyspa-siedmiu-dzwonow', startLocation: 'przystan', startDate: { month: 'Hrimmar', day: 12 } });
    expect(camp.pack.chapters.map((c) => c.title)).toEqual(['I. Przeprawa', 'II. Noc dzwonów', 'III. Siódmy dzwon']);
    expect(camp.pack.startNpcs).toEqual(['corwen', 'tamsin']);
    // The loader reads files in name order.
    expect(camp.npcs.map((n) => n.id)).toEqual(['corwen', 'orrik', 'tamsin', 'ysolde']);
    expect(camp.npcs.find((n) => n.id === 'ysolde')).toMatchObject({ name: 'Ysolde Marrow', stranger: 'Kapłanka', voice: 'piper:pl_PL-gosia-medium', cast: { gender: 'female', register: 'low' }, portrait: 'assets/npc-ysolde.png' });
    expect(camp.npcs.find((n) => n.id === 'tamsin')).toMatchObject({ name: 'Tamsin', given: 'Tamsin' });
    expect(camp.npcs.find((n) => n.id === 'tamsin')!.family).toBeUndefined();
    // Each person speaks as their people; a people the world does not know is dropped, not guessed.
    expect(Object.fromEntries(camp.npcs.map((n) => [n.id, n.people]))).toEqual({ corwen: 'czlowiek', orrik: undefined, tamsin: 'czlowiek', ysolde: 'selkar' });
    const ysoldeAsked = llm.calls.find((c) => c.messages[1]?.content.includes('rozpisz postać Ysolde'))!;
    expect(ysoldeAsked.messages[1]!.content).toContain('Jak mówią:');
    const loc = (id: string) => camp.locations.find((l) => l.id === id)!;
    const [przystan, swiatynia, krypta] = [loc('przystan'), loc('swiatynia'), loc('krypta')];
    expect(przystan).toMatchObject({ threats: ['topielec'], ambience: 'sea-night', music: 'dread', safe: true, image: 'assets/loc-przystan.png' });
    expect(swiatynia!.exits).toEqual(['przystan']);
    // The crypt had no road: it gets one from the start.
    expect(krypta).toMatchObject({ hidden: true, exits: ['przystan'] });
    expect(przystan!.exits.sort()).toEqual(['krypta', 'swiatynia']);
    expect(camp.pack.gmSecrets[0]).toContain('siódmy dzwon');

    // Pictures: the cover, three places, four people, at their sizes, beside the YAML.
    expect(images.sizes).toEqual(['1344x768', '1344x768', '1344x768', '1344x768', '768x960', '768x960', '768x960', '768x960']);
    expect(images.rendered[0]).toContain('ruined bell temple');
    const dir = join(CAMPAIGNS, 'dzwony-nad-septara');
    expect(readdirSync(join(dir, 'assets')).sort()).toEqual(['cover.png', 'loc-krypta.png', 'loc-przystan.png', 'loc-swiatynia.png', 'npc-corwen.png', 'npc-orrik.png', 'npc-tamsin.png', 'npc-ysolde.png']);

    // No em dash anywhere in what was written, and the files say who wrote them.
    for (const f of ['campaign.yaml', 'npcs/corwen.yaml', 'locations/przystan.yaml']) expect(readFileSync(join(dir, f), 'utf8')).not.toContain(EM);
    expect(readFileSync(join(dir, 'campaign.yaml'), 'utf8')).toMatch(/^# Campaign pack: Dzwony nad Septarą\. Written by the Game Master/);
    expect(camp.pack.tagline).toBe('Na wyspie bije dzwon, choć dzwonów nie ma od stu lat.');

    // The steps were fed the wiki of the place and the idea.
    const concept = llm.calls.find((c) => c.messages[1]?.content.includes('Krok 1'))!;
    expect(concept.messages[0]!.content).toContain('Septara (Kaelstrand)');
    expect(concept.messages[1]!.content).toContain('Pomysł graczy: „Dzwony, które biją same”');
    expect(concept.messages[1]!.content).toContain('[wyspa-siedmiu-dzwonow]');
    expect(concept.messages[1]!.content).toContain('[wybrzeze]');
  });

  it('a story can start from the written pack', async () => {
    const id = (await http().post('/api/campaigns').send({ packId: 'dzwony-nad-septara' }).expect(201)).body.id as string;
    const s = (await http().get(`/api/campaigns/${id}`).expect(200)).body;
    expect(s.voices.ysolde.voice).toBe('piper:pl_PL-gosia-medium');
    // A pack with a chronicle in play is not deleted.
    const refused = await http().delete('/api/adventures/dzwony-nad-septara').expect(409);
    expect(refused.body.message).toContain('kroniki');
    await http().delete(`/api/campaigns/${id}`).expect(204);
  });

  it('a failed step leaves nothing behind and tells the TV why', async () => {
    llm.failChapters = true;
    const before = readdirSync(CAMPAIGNS).sort();
    await http().post('/api/adventures').send({ place: 'nareth' }).expect(202);
    const job = await finished();
    llm.failChapters = false;
    expect(job).toMatchObject({ status: 'failed', stage: 'failed', packId: null });
    expect(job.error).toContain('Spróbujcie jeszcze raz');
    expect(readdirSync(CAMPAIGNS).sort()).toEqual(before);
    const drafts = join(process.env.STORAGE_DIR!, 'adventure-drafts');
    expect(existsSync(drafts) ? readdirSync(drafts) : []).toEqual([]);
  });

  it('"Zaskocz mnie" picks a place without a story yet', async () => {
    await http().post('/api/adventures').send({ place: null }).expect(202);
    const job = await finished();
    expect(job.status).toBe('done');
    const taken = ['zdechly-kon', 'zatoka-cichych', 'brzeziny', 'wyspa-siedmiu-dzwonow'];
    expect(taken).not.toContain(job.place.id);
    // The same title again: the pack gets an id of its own.
    expect(job.packId).toBe('dzwony-nad-septara-2');
    await http().delete(`/api/adventures/${job.packId}`).expect(204);
  });

  it('deletes a written pack, never a hand-written one', async () => {
    await http().delete('/api/adventures/ostatnie-swiatlo').expect(403);
    await http().delete('/api/adventures/nie-ma-takiej').expect(404);
    await http().delete('/api/adventures/dzwony-nad-septara').expect(204);
    expect(existsSync(join(CAMPAIGNS, 'dzwony-nad-septara'))).toBe(false);
    expect((await packs()).map((p) => p.id)).not.toContain('dzwony-nad-septara');
    expect(existsSync(join(CAMPAIGNS, 'ostatnie-swiatlo'))).toBe(true);
  });
});

describe('adventure building blocks', () => {
  it('cleans the em dash out and makes ascii ids', () => {
    expect(noEmDash(`Las ${EM} ciemny ${EM}.`)).toBe('Las, ciemny.');
    expect(noEmDash(`${EM} Kto tam?`)).toBe('Kto tam?');
    expect(slugId('Ósmy gość, Łódź!')).toBe('osmy-gosc-lodz');
  });

  it('fixes dates, chapter titles and voices deterministically', () => {
    const calendar = loadLibrary(CONTENT_SANDBOX).worlds.get('eryndor')!.world.calendar!;
    expect(startDateIn(calendar, 'NERISEL', 45)).toEqual({ month: 'Nerisel', day: 30 });
    expect(startDateIn(calendar, 'Luty', 3)).toEqual({ month: 'Aurenis', day: 3 });
    expect(chapterTitle('Rozdział 2: Noc', 1)).toBe('II. Noc');
    expect(voiceFor('male', 'low').voice).toBe('piper:pl_PL-darkman-medium');
    expect(voiceFor('male', 'high').voice).toBe('piper:pl_PL-mc_speech-medium');
    expect(voiceFor('female', 'high')).toMatchObject({ voice: 'piper:pl_PL-gosia-medium', voiceStyle: { pitch: 2 } });
  });

  it('refuses fewer than three distinct places', () => {
    const l = { key: 'a', name: 'A', description: 'd', mood: 'm', timeOfDay: '', weather: '', features: [], exits: [], threats: [], ambience: 'x', music: 'y', safe: false, hidden: false, imagePrompt: 'p' };
    expect(locationsOf({ locations: [l, { ...l, key: 'b' }], start: 'a' }, { creatures: new Set(), ambience: [], music: [] })).toBeNull();
  });

  it('reads the wiki around a place: its page, its region, peoples, factions and creatures tied to them', () => {
    const world = loadLibrary(CONTENT_SANDBOX).worlds.get('eryndor')!;
    const lore = gatherLore(world, placeOf(world, 'zdechly-kon')!);
    expect(lore.place?.id).toBe('zdechly-kon');
    expect(lore.region?.id).toBe('varkhen');
    expect(lore.peoples.map((p) => p.id)).toContain('fenr');
    expect(lore.peoples.length).toBeGreaterThan(0);
    expect(lore.factions.length).toBeGreaterThan(0);
    expect(lore.bestiary.length).toBeGreaterThan(4);
    expect(lore.bestiary.map((b) => b.id)).toContain('zamieciarz');
  });
});
