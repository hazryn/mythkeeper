import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { CampaignPhase, Encounter, FinaleView, KnownName, LegacyEntry, Location, Npc, PlaceEvent, Tone, VoiceSetting } from '@mythkeeper/engine';
import { Seat } from './seat.entity';

/** One playthrough of a campaign pack by one group of players. */
/** A thing the story showed in a place (chips on the counter, a pistol in the barman's belt): the only things a hero may pick up there, each once (16.12.2026). */
export interface SceneThing {
  id: string;
  name: string;
  placeId: string | null;
  /** Who has it in hand now, or null when it lies about. */
  holder: string | null;
  /** Whose it is (the barman's glass), or null when nobody's. */
  owner: string | null;
  /** The money in it, when the story said the sum. */
  amount: number | null;
  /** A hero took it: it is in their pack or purse now, not in the place. */
  taken: boolean;
  /** The seat of the hero who put it down here out of their pack: theirs to take back. */
  left?: string;
  /** Taken, though the story never showed it lying here: it counts as gone only for "the same one" taken again. */
  unshown?: boolean;
  at: string;
}

/** A price a seller named for what a hero asked for, open until the hero pays or leaves. */
export interface SceneOffer {
  id: string;
  npc: string;
  item: string;
  price: number;
  placeId: string | null;
  at: string;
}

/** A goal of the heroes as the campaign keeps it. */
export interface StoredGoal {
  id: number;
  kind: 'main' | 'side';
  text: string;
  done: boolean;
  doneAt: string | null;
  /** Closed because the story made it impossible, not reached. */
  lost?: boolean;
  /** Of the main goal: the steps of the scene toward it, kept by the goal keeper. */
  steps?: { text: string; done: boolean; doneAt: string | null }[];
}

/** A cast member's changed look: in Polish for the GM, and the portrait painted for it (null while it is being painted or when painting failed). */
export interface CastLook {
  look: string;
  portrait: string | null;
}

@Entity('campaigns')
// One way on from each finished story: the heroes cannot live two sequels at once.
@Index('uq_campaign_sequel_of', ['sequelOf'], { unique: true })
export class Campaign {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'pack_id' })
  packId: string;

  @Column({ type: 'varchar', length: 20, default: 'lobby' })
  phase: CampaignPhase;

  @Column({ type: 'jsonb' })
  tone: Tone;

  @Column({ type: 'jsonb', default: {} })
  voices: Record<string, VoiceSetting>;

  @Column({ name: 'chapter_id', type: 'varchar', nullable: true })
  chapterId: string | null;

  @Column({ name: 'location_id', type: 'varchar', nullable: true })
  locationId: string | null;

  @Column({ name: 'npcs_present', type: 'text', array: true, default: '{}' })
  npcsPresent: string[];

  /** NPC ids of those who travel with the heroes: they go along from place to place until the story parts them. */
  @Column({ type: 'text', array: true, default: '{}' })
  companions: string[];

  @Column({ type: 'text', nullable: true })
  bond: string | null;

  /** Rolling summary of older events, so the prompt stays short. */
  @Column({ type: 'text', default: '' })
  summary: string;

  @Column({ type: 'jsonb', default: {} })
  suggestions: Record<string, string[]>;

  /** The fight in progress, or null outside combat. */
  @Column({ type: 'jsonb', nullable: true })
  encounter: Encounter | null;

  /** What the heroes know they must do, numbered from 1 in the order learned; a reached goal stays, marked done. */
  @Column({ type: 'jsonb', default: [] })
  goals: StoredGoal[];

  /** Where each character of the cast was last seen, by npc id: those the heroes left behind are still there when they come back. */
  @Column({ type: 'jsonb', default: {} })
  whereabouts: Record<string, string>;

  /** Lasting changes the heroes left in places, by location id, oldest first: the place stays as they left it. */
  @Column({ name: 'place_notes', type: 'jsonb', default: {} })
  placeNotes: Record<string, string[]>;

  /** What happened in each place, by location id, oldest first: discoveries, promises and turning points, so a return brings them back. */
  @Column({ name: 'place_log', type: 'jsonb', default: {} })
  placeLog: Record<string, PlaceEvent[]>;

  /** People the GM brought into this story who joined its cast (a name, a role, a look, a voice, a portrait), in the pack's NPC shape. */
  @Column({ type: 'jsonb', default: [] })
  extras: Npc[];

  /** How people of the cast look now, by NPC id, when the story changed them (the boy fading away, a wound, new clothes): the look the GM is told and the portrait repainted from the old one. */
  @Column({ type: 'jsonb', default: {} })
  looks: Record<string, CastLook>;

  /** Places the heroes reached that the adventure does not have, in the pack's location shape; their pictures are painted during play into scene_art.base. */
  @Column({ type: 'jsonb', default: [] })
  places: Location[];

  /** The table's name with the world's factions, by faction page id, from -5 to 5; factions with no opinion are left out. */
  @Column({ type: 'jsonb', default: {} })
  standing: Record<string, number>;

  /** Today, as days since the first day of the world calendar's start year; null until the story starts (then the pack's start date). */
  @Column({ name: 'game_day', type: 'int', nullable: true })
  gameDay: number | null;

  /** The time of day the story has reached (rano, południe, popołudnie, wieczór, noc); null until it first changes, then it stands over each place's own time of day. */
  @Column({ name: 'time_of_day', type: 'varchar', length: 20, nullable: true })
  timeOfDay: string | null;

  /** The story's clock in minutes since midnight of the game day; null until the story first moves it, then the time of day follows from it. */
  @Column({ type: 'int', nullable: true })
  clock: number | null;

  /** When the last chapter closed and the epilogue was told; null while the story goes on. */
  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  /** The epilogue and the facts the world keeps, written when the story ended. */
  @Column({ type: 'jsonb', nullable: true })
  finale: (FinaleView & { legacy: string[] }) | null;

  /** After the epilogue the table chose to stay in this story a while longer. */
  @Column({ default: false })
  lingering: boolean;

  /** What the table has heard of each person's name, by NPC id. Null until it is first worked out (stories that predate it). */
  @Column({ name: 'known_names', type: 'jsonb', nullable: true })
  knownNames: Record<string, KnownName> | null;

  /** Scene pictures redrawn as the story goes (media URLs): per place the lasting one, and the moment on screen now with its place. */
  @Column({ name: 'scene_art', type: 'jsonb', default: { base: {}, now: null } })
  sceneArt: SceneArt;

  /** The campaign these heroes came from, when this one is a sequel. */
  @Column({ name: 'sequel_of', type: 'uuid', nullable: true })
  sequelOf: string | null;

  /** Earlier campaigns of these heroes in this world, oldest first: the GM keeps them in mind. */
  @Column({ type: 'jsonb', default: [] })
  legacy: LegacyEntry[];

  /** The things the story showed in the places, see SceneThing. */
  @Column({ type: 'jsonb', default: [] })
  things: SceneThing[];

  /** The sellers' open prices, see SceneOffer. */
  @Column({ type: 'jsonb', default: [] })
  offers: SceneOffer[];

  @OneToMany(() => Seat, (s) => s.campaign)
  seats: Seat[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

export interface SceneArt {
  base: Record<string, string>;
  now: { location: string; url: string } | null;
}
