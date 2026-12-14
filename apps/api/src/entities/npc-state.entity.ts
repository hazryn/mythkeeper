import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('npc_states')
export class NpcState {
  @PrimaryColumn({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @PrimaryColumn({ name: 'npc_id', type: 'varchar', length: 60 })
  npcId: string;

  @Column({ type: 'smallint', default: 0 })
  attitude: number;

  @Column({ default: false })
  met: boolean;
}
