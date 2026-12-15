import { wikiLinks } from './wiki';
import { rulesetWikiPages } from './magic';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { Ruleset, rulesetSchema, validateRuleset } from './ruleset';
import { LoadedCampaign, LoreEntry, World, campaignPackSchema, locationSchema, loreEntrySchema, npcSchema, validateCampaign, validateThreats, worldSchema } from './content';
import { Enemy, enemySchema } from './combat';
import { AudioPack, audioPackSchema } from './cues';

export class ContentError extends Error {
  constructor(public readonly file: string, message: string) {
    super(`${file}: ${message}`);
  }
}

function readYaml(file: string): unknown {
  try {
    return parseYaml(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new ContentError(file, `invalid YAML (${(e as Error).message})`);
  }
}

function parseWith<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown, file: string): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; ');
    throw new ContentError(file, msg);
  }
  return r.data;
}

function yamlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort().map((f) => join(dir, f));
}

export function loadRuleset(dir: string): Ruleset {
  const file = join(dir, 'ruleset.yaml');
  // The spell book and the elixir list are long enough for files of their own (spells.yaml, elixirs.yaml: a YAML list each).
  const extra = (name: string) => (existsSync(join(dir, name)) ? (readYaml(join(dir, name)) as unknown[]) : undefined);
  const raw = readYaml(file) as Record<string, unknown>;
  const spells = extra('spells.yaml');
  const elixirs = extra('elixirs.yaml');
  const ruleset = parseWith(rulesetSchema, { ...raw, ...(spells ? { spells } : {}), ...(elixirs ? { elixirs } : {}) }, file);
  const problems = validateRuleset(ruleset);
  if (problems.length) throw new ContentError(file, problems.join('; '));
  return ruleset;
}

/** Lore entries are Markdown files with a small YAML front matter block (title, access). */
export function parseLoreFile(file: string, raw: string): LoreEntry {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new ContentError(file, 'missing front matter');
  let meta: Record<string, unknown>;
  try {
    meta = parseYaml(m[1]) as Record<string, unknown>;
  } catch (e) {
    throw new ContentError(file, `invalid front matter (${(e as Error).message})`);
  }
  return parseWith(loreEntrySchema, { id: basename(file, extname(file)), ...meta, body: m[2].trim() }, file);
}

export interface LoadedWorld {
  world: World;
  lore: LoreEntry[];
  /** Creatures of the world (bestiary/*.yaml); campaigns pick their threats from here. */
  bestiary: Enemy[];
  dir: string;
}

/** A world pack. Given the rulesets, its wiki also gets the pages made from the world's ruleset (spell books, elixirs). */
export function loadWorld(dir: string, rulesets?: ReadonlyMap<string, Ruleset>): LoadedWorld {
  const file = join(dir, 'world.yaml');
  const world = parseWith(worldSchema, readYaml(file), file);
  const ruleset = rulesets?.get(world.ruleset);
  const loreDir = join(dir, 'lore');
  // Pages may sit in folders (lore/ludy/fenrowie.md); the file name is the page id, unique across the world.
  const lore = existsSync(loreDir)
    ? (readdirSync(loreDir, { recursive: true }) as string[])
        .filter((f) => f.endsWith('.md'))
        .sort()
        .map((f) => parseLoreFile(join(loreDir, f), readFileSync(join(loreDir, f), 'utf8')))
    : [];
  if (ruleset) lore.push(...rulesetWikiPages(ruleset));
  const pages = new Set<string>();
  for (const p of lore) {
    if (pages.has(p.id)) throw new ContentError(loreDir, `duplicate wiki page ${p.id}`);
    pages.add(p.id);
  }
  for (const p of lore) {
    const broken = wikiLinks(p.body).filter((id) => !pages.has(id));
    if (broken.length) throw new ContentError(join(loreDir, p.id), `links to missing wiki pages: ${broken.join(', ')}`);
    const factions = new Set(lore.filter((x) => x.kind === 'faction').map((x) => x.id));
    const strangers = [...p.allies, ...p.foes].filter((id) => !factions.has(id) || id === p.id);
    if (strangers.length) throw new ContentError(join(loreDir, p.id), `allies and foes must be other factions: ${strangers.join(', ')}`);
  }
  const bestiary = yamlFiles(join(dir, 'bestiary')).map((f) => parseWith(enemySchema, readYaml(f), f));
  const map = world.map;
  if (map) {
    const regions = new Set(map.regions.map((r) => r.id));
    const seen = new Set<string>();
    for (const p of map.places) {
      if (seen.has(p.id)) throw new ContentError(file, `duplicate map place ${p.id}`);
      if (!regions.has(p.region)) throw new ContentError(file, `map place ${p.id} is in unknown region ${p.region}`);
      seen.add(p.id);
    }
  }
  const ids = new Set<string>();
  for (const e of bestiary) {
    if (ids.has(e.id)) throw new ContentError(join(dir, 'bestiary'), `duplicate creature id ${e.id}`);
    ids.add(e.id);
  }
  return { world, lore, bestiary, dir };
}

export interface LoadedCampaignPack extends LoadedCampaign {
  dir: string;
}

export function loadCampaign(dir: string): LoadedCampaignPack {
  const file = join(dir, 'campaign.yaml');
  const pack = parseWith(campaignPackSchema, readYaml(file), file);
  const npcs = yamlFiles(join(dir, 'npcs')).map((f) => parseWith(npcSchema, readYaml(f), f));
  const locations = yamlFiles(join(dir, 'locations')).map((f) => parseWith(locationSchema, readYaml(f), f));
  const loaded = { pack, npcs, locations, dir };
  const problems = validateCampaign(loaded);
  if (problems.length) throw new ContentError(file, problems.join('; '));
  return loaded;
}

export interface ContentLibrary {
  rulesets: Map<string, Ruleset>;
  worlds: Map<string, LoadedWorld>;
  campaigns: Map<string, LoadedCampaignPack & { worldId: string }>;
}

/** Loads every ruleset, world and campaign under a content root (rulesets, worlds and their campaigns directories). */
export function loadLibrary(root: string): ContentLibrary {
  const lib: ContentLibrary = { rulesets: new Map(), worlds: new Map(), campaigns: new Map() };
  const rulesetsDir = join(root, 'rulesets');
  for (const name of existsSync(rulesetsDir) ? readdirSync(rulesetsDir) : []) {
    const r = loadRuleset(join(rulesetsDir, name));
    lib.rulesets.set(r.id, r);
  }
  const worldsDir = join(root, 'worlds');
  for (const name of existsSync(worldsDir) ? readdirSync(worldsDir) : []) {
    const w = loadWorld(join(worldsDir, name), lib.rulesets);
    if (!lib.rulesets.has(w.world.ruleset)) throw new ContentError(join(worldsDir, name, 'world.yaml'), `unknown ruleset ${w.world.ruleset}`);
    lib.worlds.set(w.world.id, w);
    const campaignsDir = join(worldsDir, name, 'campaigns');
    for (const c of existsSync(campaignsDir) ? readdirSync(campaignsDir) : []) {
      const camp = loadWorldCampaign(join(campaignsDir, c), w);
      if (lib.campaigns.has(camp.pack.id)) throw new ContentError(join(campaignsDir, c, 'campaign.yaml'), `duplicate campaign id ${camp.pack.id}`);
      lib.campaigns.set(camp.pack.id, camp);
    }
  }
  return lib;
}

/** A campaign pack checked against the world it belongs to: the world id, its place on the great map, its start month in the calendar and its threats in the bestiary. */
export function loadWorldCampaign(dir: string, w: LoadedWorld): LoadedCampaignPack & { worldId: string } {
  const file = join(dir, 'campaign.yaml');
  const camp = loadCampaign(dir);
  if (camp.pack.world !== w.world.id) throw new ContentError(file, `campaign belongs to world ${camp.pack.world}, found under ${w.world.id}`);
  const place = camp.pack.worldPlace;
  if (place && !w.world.map?.places.some((p) => p.id === place)) throw new ContentError(file, `worldPlace ${place} is not on the map of ${w.world.id}`);
  const start = camp.pack.startDate;
  if (start && !w.world.calendar?.months.some((m) => m.name === start.month)) throw new ContentError(file, `startDate month ${start.month} is not in the calendar of ${w.world.id}`);
  const threats = validateThreats(camp, new Set(w.bestiary.map((e) => e.id)));
  if (threats.length) throw new ContentError(file, threats.join('; '));
  const peoples = new Set([...Object.keys(w.world.speech), ...w.lore.filter((e) => e.kind === 'people').map((e) => e.id)]);
  const strangers = camp.npcs.filter((n) => n.people && !peoples.has(n.people)).map((n) => `NPC ${n.id} belongs to unknown people ${n.people}`);
  if (strangers.length) throw new ContentError(file, strangers.join('; '));
  return { ...camp, worldId: w.world.id };
}

/** A world's audio pack (audio/audio.yaml), or null when the world has none. Throws a ContentError on a file that does not parse. */
export function loadAudioPack(worldDir: string): AudioPack | null {
  const file = join(worldDir, 'audio', 'audio.yaml');
  return existsSync(file) ? parseWith(audioPackSchema, readYaml(file), file) : null;
}
