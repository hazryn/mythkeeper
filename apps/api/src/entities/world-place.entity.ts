import type { Location } from '@mythkeeper/engine';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** A place the heroes have been to or found, kept with the world: its longer story for the wiki, its picture and the places next door, so a later story at the same spot of the great map finds it again. */
@Entity('world_places')
@Index(['worldId', 'area', 'key'], { unique: true })
export class WorldPlace {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'world_id', type: 'varchar', length: 60 })
  worldId: string;

  /** The spot of the great map the place lies at ("stacja-centralna"), or the adventure's own id when it has none. */
  @Column({ type: 'varchar', length: 80 })
  area: string;

  /** The name folded, by which the place is found again. */
  @Column({ type: 'varchar', length: 80 })
  key: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  /** The place as a story plays it (description, mood, sounds, the painter's words), without its roads and pin. */
  @Column({ type: 'jsonb' })
  location: Omit<Location, 'id' | 'exits' | 'pin'>;

  /** Names of the places it lies next door to. */
  @Column({ type: 'jsonb', default: [] })
  near: string[];

  /** The longer story of the place for the wiki, written on the first visit. */
  @Column({ type: 'text', nullable: true })
  lore: string | null;

  /** Its painted picture, kept with the world so it outlives the story it was painted in. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  image: string | null;

  /** Found during play, not a place of an adventure: a later story takes it in by the places next door. */
  @Column({ default: false })
  found: boolean;

  @Column({ name: 'campaign_id', type: 'uuid', nullable: true })
  campaignId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
