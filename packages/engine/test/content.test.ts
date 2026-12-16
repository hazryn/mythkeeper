import { z } from 'zod';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ContentError, loadCampaign, loadLibrary, parseLoreFile } from '../src/loader';
import { aftermathSchema, creatorTurnSchema, extractJson, interpretSchema, toJsonSchema } from '../src/protocol';
import { CONTENT_ROOT } from './helpers';
import { knownPlaces } from '../src/content';

describe('content library', () => {
  it('loads the shipped ruleset, world and campaign without problems', () => {
    const lib = loadLibrary(CONTENT_ROOT);
    expect([...lib.rulesets.keys()]).toEqual(['d20-kalvera', 'd20-mythkeeper']);
    const world = lib.worlds.get('eryndor')!;
    expect(world.lore.length).toBeGreaterThan(5);
    expect(world.lore.some((l) => l.access === 'gm')).toBe(true);
    const camp = lib.campaigns.get('ostatnie-swiatlo')!;
    expect(camp.worldId).toBe('eryndor');
    expect(camp.npcs.map((n) => n.id)).toContain('mira');
    expect(camp.locations.map((l) => l.id)).toContain(camp.pack.startLocation);
    expect(world.bestiary.map((e) => e.id)).toEqual(expect.arrayContaining(['szeptacz', 'zapomniany', 'popielnik']));
    expect(camp.locations.find((l) => l.id === 'gospoda')?.safe).toBe(true);
    expect(camp.locations.flatMap((l) => l.threats).every((t) => world.bestiary.some((e) => e.id === t))).toBe(true);
  });

  it('puts every shipped campaign on the great map of its world, and the map files exist', () => {
    const lib = loadLibrary(CONTENT_ROOT);
    for (const world of lib.worlds.values()) {
      const map = world.world.map!;
      expect(map.places.length).toBeGreaterThan(10);
      for (const c of lib.campaigns.values()) if (c.worldId === world.world.id) expect(map.places.map((p) => p.id)).toContain(c.pack.worldPlace);
      for (const level of map.levels) expect(existsSync(join(world.dir, level.file))).toBe(true);
      const tiles = map.tiles;
      if (tiles) for (let row = 0; row < tiles.rows; row++) for (let col = 0; col < tiles.cols; col++) expect(existsSync(join(world.dir, tiles.pattern.replace('{row}', String(row)).replace('{col}', String(col))))).toBe(true);
    }
  });

  it('loads Kalvera: its own ruleset words, GM wording, wiki pages for every map place and people, and a starting adventure', () => {
    const lib = loadLibrary(CONTENT_ROOT);
    const world = lib.worlds.get('kalvera')!;
    const ruleset = lib.rulesets.get('d20-kalvera')!;
    expect(world.world.ruleset).toBe('d20-kalvera');
    expect(ruleset.terms.currencyShort).toBe('kr');
    expect(ruleset.elixirs.map((e) => e.id)).toContain(ruleset.terms.healingElixir);
    expect(world.world.gm.rules.length).toBeGreaterThan(0);
    const pages = new Set(world.lore.map((p) => p.id));
    for (const p of world.world.map!.places) expect(pages).toContain(p.id);
    for (const r of world.world.map!.regions) expect(pages).toContain(r.id);
    for (const a of ruleset.ancestries) expect(pages).toContain(a.id);
    expect(pages).toContain(ruleset.terms.elixirPage.id);
    const camp = lib.campaigns.get('abonament-po-smierci')!;
    expect(camp.worldId).toBe('kalvera');
    expect(camp.locations.map((l) => l.id)).toContain(camp.pack.startLocation);
    expect(camp.locations.flatMap((l) => l.threats).every((t) => world.bestiary.some((e) => e.id === t))).toBe(true);
  });

  it('keeps the Eryndor wording of the Art of Echo in the d20 Mythkeeper terms', () => {
    const lib = loadLibrary(CONTENT_ROOT);
    const t = lib.rulesets.get('d20-mythkeeper')!.terms;
    expect([t.currency, t.currencyShort, t.strain, t.healingElixir, t.elixirPage.id]).toEqual(['srebrnych koron', 'sk', 'Napięcie Echa', 'mikstura-lecznicza', 'eliksiry']);
    expect(lib.worlds.get('eryndor')!.world.gm.namesLike).toBe('jak z fantasy');
  });

  it('rejects a location threat missing from the world bestiary', () => {
    const root = mkdtempSync(join(tmpdir(), 'mk-threat-'));
    const rs = join(CONTENT_ROOT, 'rulesets', 'd20-mythkeeper');
    mkdirSync(join(root, 'rulesets', 'd20-mythkeeper'), { recursive: true });
    for (const f of ['ruleset.yaml', 'spells.yaml', 'elixirs.yaml']) if (existsSync(join(rs, f))) writeFileSync(join(root, 'rulesets', 'd20-mythkeeper', f), readFileSync(join(rs, f), 'utf8'));
    const w = join(root, 'worlds', 'w');
    mkdirSync(join(w, 'bestiary'), { recursive: true });
    writeFileSync(join(w, 'world.yaml'), 'id: w\nname: W\ntitle: W\nruleset: d20-mythkeeper\nsummary: s\nartStyle: a\nnarratorVoice: piper:x\n');
    writeFileSync(join(w, 'bestiary', 'wilk.yaml'), 'id: wilk\nname: Wilk\ndescription: d\nhp: 5\ndefense: 10\nattack: 2\ndamage: k4\n');
    const c = join(w, 'campaigns', 'c');
    mkdirSync(join(c, 'locations'), { recursive: true });
    writeFileSync(join(c, 'campaign.yaml'), 'id: c\nworld: w\ntitle: C\ntagline: t\ndescription: d\nplayers: { min: 1, max: 2 }\npremise: p\nopening: o\nstartLocation: las\nbondQuestion: q\nchapters: [{ id: a, title: A, goal: g }]\n');
    writeFileSync(join(c, 'locations', 'las.yaml'), 'id: las\nname: Las\ndescription: d\nmood: m\nthreats: [wilk, smok]\n');
    expect(() => loadLibrary(root)).toThrow(/unknown threat smok/);
  });

  it('reports referential problems with the file name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mk-camp-'));
    mkdirSync(join(dir, 'npcs'));
    mkdirSync(join(dir, 'locations'));
    writeFileSync(
      join(dir, 'campaign.yaml'),
      'id: test\nworld: eryndor\ntitle: T\ntagline: T\ndescription: D\nplayers: {min: 1, max: 2}\npremise: P\nopening: O\nstartLocation: nowhere\nbondQuestion: B\nchapters: [{id: a, title: A, goal: G}]\n',
    );
    expect(() => loadCampaign(dir)).toThrow(ContentError);
    expect(() => loadCampaign(dir)).toThrow(/unknown start location nowhere/);
  });

  it('parses lore front matter and rejects files without it', () => {
    expect(parseLoreFile('x/a.md', '---\ntitle: A\naccess: gm\n---\nTreść')).toEqual({ id: 'a', title: 'A', access: 'gm', kind: 'other', summary: '', aliases: [], allies: [], foes: [], body: 'Treść' });
    expect(() => parseLoreFile('x/b.md', 'bez nagłówka')).toThrow(ContentError);
  });
});

describe('protocol', () => {
  it('produces JSON schemas for Ollama structured output', () => {
    const s = toJsonSchema(interpretSchema) as { type: string; required: string[]; properties: Record<string, { enum?: string[] }> };
    expect(s.type).toBe('object');
    expect(s.required).toContain('kind');
    expect(s.properties.kind.enum).toContain('TABLE_TALK');
    expect(toJsonSchema(aftermathSchema)).toHaveProperty('properties.suggestions1');
    expect(toJsonSchema(creatorTurnSchema)).toHaveProperty('properties.draft');
  });

  it('keeps bounds of 2000 and more out of the grammar, which Ollama cannot build', () => {
    const s = toJsonSchema(z.object({ premise: z.string().min(80).max(2200), title: z.string().max(70), list: z.array(z.string().max(3000)).max(5) })) as { properties: Record<string, Record<string, unknown> & { items?: Record<string, unknown> }> };
    expect(s.properties.premise).not.toHaveProperty('maxLength');
    expect(s.properties.premise.minLength).toBe(80);
    expect(s.properties.title.maxLength).toBe(70);
    expect(s.properties.list.items).not.toHaveProperty('maxLength');
    expect(s.properties.list.maxItems).toBe(5);
  });

  it('extracts JSON from fenced or chatty model output', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Oto wynik: {"a": {"b": 2}} dziękuję')).toEqual({ a: { b: 2 } });
    expect(extractJson('nic tu nie ma')).toBeNull();
  });
});

describe('knownPlaces', () => {
  const loc = (id: string, exits: string[], pin = true) => ({ id, name: id.toUpperCase(), description: '', mood: '', timeOfDay: '', weather: '', ambience: 'silence', music: 'dread', exits, features: [], threats: [], safe: false, hidden: false, ...(pin ? { pin: { x: 10, y: 20 } } : {}) });
  const village = [loc('gospoda', ['plac']), loc('plac', ['gospoda', 'most', 'cmentarz']), loc('most', ['plac', 'bor']), loc('cmentarz', ['plac']), loc('bor', ['most'])];

  it('shows visited places and the roads one step out, and hides the rest under the fog', () => {
    const map = knownPlaces(village, ['gospoda'], 'plac');
    expect(map.map((p) => [p.id, p.visited, p.current])).toEqual([
      ['gospoda', true, false],
      ['plac', true, true],
      ['most', false, false],
      ['cmentarz', false, false],
    ]);
    expect(map.find((p) => p.id === 'most')!.exits).toEqual(['plac']);
  });

  it('keeps a hidden place off the map until the heroes have been there', () => {
    const cellar = { ...loc('piwnica', ['plac']), hidden: true };
    const square = loc('plac', ['piwnica']);
    expect(knownPlaces([square, cellar], [], 'plac').map((p) => p.id)).toEqual(['plac']);
    const after = knownPlaces([square, cellar], ['piwnica'], 'plac');
    expect(after.map((p) => [p.id, p.visited])).toEqual([['plac', true], ['piwnica', true]]);
    expect(after.find((p) => p.id === 'plac')!.exits).toEqual(['piwnica']);
  });

  it('leaves out places without a pin', () => {
    expect(knownPlaces([loc('a', ['b']), loc('b', ['a'], false)], [], 'a').map((p) => p.id)).toEqual(['a']);
  });
});
