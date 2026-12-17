import type { NpcBio, NpcBonds } from '@mythkeeper/engine';
import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('npc_states')
export class NpcState {
  @PrimaryColumn({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @PrimaryColumn({ name: 'npc_id', type: 'varchar', length: 60 })
  npcId: string;

  /** Toward the whole party. */
  @Column({ type: 'smallint', default: 0 })
  attitude: number;

  /** Toward one hero, by seat: a level and the kind of bond (a lover, an enemy), once it differs from the party. */
  @Column({ type: 'jsonb', default: {} })
  bonds: NpcBonds;

  @Column({ default: false })
  met: boolean;

  /** Who this person is in this story (work, life, likes, fears, money, yesterday and today), written by the GM model when the pack has none for them. */
  @Column({ type: 'jsonb', nullable: true })
  bio: NpcBio | null;
}
