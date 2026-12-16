import { z } from 'zod';

/** What ties a person to one hero beyond liking: love, friendship, hatred or fear. Each makes the person talk and act differently toward that hero alone. */
export const BOND_KINDS = ['love', 'friend', 'hate', 'fear'] as const;
export type BondKind = (typeof BOND_KINDS)[number];

/** How a person stands with one hero: a level from -5 (hatred) to 5 (devotion) and the kind of their bond, if any. */
export const npcBondSchema = z.object({ level: z.number().int().min(-5).max(5), kind: z.enum(BOND_KINDS).nullable() });
export type NpcBond = z.infer<typeof npcBondSchema>;
/** A person's own bonds, by the hero's seat; a hero without one is seen with the attitude toward the whole party. */
export type NpcBonds = Partial<Record<'1' | '2', NpcBond>>;

export interface RelationChange {
  /** One hero (the one who did it), or the whole party. */
  seat: 'all' | '1' | '2';
  delta: number;
  /** A new kind of bond with that hero; "none" ends the one there was; null leaves it as it is. */
  kind: BondKind | 'none' | null;
}

const clamp = (n: number) => Math.max(-5, Math.min(5, n));

/** Love and friendship do not sink below liking, nor hatred rise above enmity, while they last: a quarrel between lovers is still love. */
function settle(b: NpcBond): NpcBond {
  if (b.kind === 'love' || b.kind === 'friend') return { ...b, level: Math.max(b.level, 3) };
  if (b.kind === 'hate') return { ...b, level: Math.min(b.level, -3) };
  return b;
}

/** One bad word does not turn a friend into an enemy, nor one kind deed an enemy into a lover: a warm bond (or a warm standing) that would flip to hatred only ends, and the level drops; hatred is earned once the level has sunk to dislike. The same the other way round. */
function turned(was: NpcBond, kind: BondKind | null, level: number): BondKind | null {
  if (kind === 'hate' && (was.kind === 'love' || was.kind === 'friend' || level > 0)) return null;
  if ((kind === 'love' || kind === 'friend') && (was.kind === 'hate' || level < 0)) return null;
  return kind;
}

/** How a person stands with the hero in this seat: their own bond, or the attitude toward the whole party. */
export function bondOf(state: { attitude: number; bonds?: NpcBonds | null }, seat: '1' | '2'): NpcBond {
  return state.bonds?.[seat] ?? { level: state.attitude, kind: null };
}

/** One change the scribe saw, at most two steps a turn: toward one hero (from the party attitude when they had no bond yet), or toward the whole party and every bond with it. */
export function applyRelation(state: { attitude: number; bonds?: NpcBonds | null }, r: RelationChange, seats: readonly ('1' | '2')[] = []): { attitude: number; bonds: NpcBonds } {
  const delta = Math.max(-2, Math.min(2, Math.round(r.delta)));
  const bonds: NpcBonds = { ...(state.bonds ?? {}) };
  if (r.seat === 'all') {
    // A kind of bond with the whole party ("Hanu feeds them and shares what he knows": friendship) is a bond with every hero in the story who has none yet; a lover stays a lover.
    const given = r.kind && r.kind !== 'none' ? seats.filter((k) => !bonds[k]?.kind) : [];
    for (const k of given) {
      const level = clamp(bondOf(state, k).level + delta);
      bonds[k] = settle({ level, kind: turned(bondOf(state, k), r.kind as BondKind, level) });
    }
    for (const k of Object.keys(bonds) as ('1' | '2')[]) if (!given.includes(k)) bonds[k] = settle({ ...bonds[k]!, level: clamp(bonds[k]!.level + delta) });
    return { attitude: clamp(state.attitude + delta), bonds };
  }
  const was = bondOf(state, r.seat);
  const level = clamp(was.level + delta);
  bonds[r.seat] = settle({ level, kind: turned(was, r.kind === 'none' ? null : (r.kind ?? was.kind), level) });
  return { attitude: state.attitude, bonds };
}

/** The hero's pronoun in the forms the GM's lines need ("mówi do niego", "ufa jej", "z nim"). */
const FORMS = {
  on: { go: 'go', mu: 'mu', niego: 'niego', nim: 'nim', jego: 'jego' },
  ona: { go: 'ją', mu: 'jej', niego: 'niej', nim: 'nią', jego: 'jej' },
  ono: { go: 'je', mu: 'mu', niego: 'niego', nim: 'nim', jego: 'jego' },
} as const;

/** How the person talks and acts toward one hero, for the GM: the kind of bond first, else the level. */
export function bondText(b: NpcBond, pronouns: 'on' | 'ona' | 'ono' | string): string {
  const f = FORMS[pronouns as keyof typeof FORMS] ?? FORMS.on;
  switch (b.kind) {
    case 'love':
      return `miłość: mówi do ${f.niego} czule i poufale, jak kochanek albo kochanka (zdrobnienia, dotyk, troska, zazdrość), staje po ${f.jego} stronie i zrobi dla ${f.niego} prawie wszystko`;
    case 'friend':
      return `przyjaźń: mówi do ${f.niego} swobodnie jak do przyjaciela, żartuje z ${f.nim}, pomaga bez pytania o zapłatę i mówi ${f.mu} prawdę, nawet niewygodną`;
    case 'hate':
      return `nienawiść: nie chce z ${f.nim} współpracować: odmawia, zbywa albo kłamie, nie pomoże nawet za pieniądze, docina ${f.mu} przy każdej okazji i czeka, by ${f.mu} zaszkodzić; bez wyraźnego powodu nie atakuje`;
    case 'fear':
      return `strach: boi się ${f.go}, unika ${f.jego} wzroku, mówi szybko i ulegle, zrobi, co ${f.mu} każe, ale przy pierwszej okazji ucieknie albo ${f.go} wyda`;
  }
  if (b.level <= -4) return `wrogi: odmawia pomocy, mówi do ${f.niego} krótko i złośliwie, pomaga najwyżej pod przymusem albo za wysoką cenę`;
  if (b.level <= -2) return `nieufny: zbywa ${f.go}, twardo się targuje i nie mówi ${f.mu} więcej, niż musi`;
  if (b.level >= 4) return `oddany: ufa ${f.mu}, pomaga ${f.mu} i ryzykuje dla ${f.niego}`;
  if (b.level >= 2) return `życzliwy: chętnie z ${f.nim} rozmawia i pomaga ${f.mu}`;
  return 'neutralny';
}
