import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Mechanical facts: dice rolls, moves, relation changes. Append-only. */
@Entity('game_events')
@Index('ix_events_campaign', ['campaignId', 'id'])
// Lookups by kind on every broadcast (moves for the map, the last recap).
@Index('ix_events_campaign_type', ['campaignId', 'type'])
export class GameEvent {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @Column({ name: 'turn_id', type: 'uuid', nullable: true })
  turnId: string | null;

  @Column({ type: 'varchar', length: 40 })
  type: string;

  @Column({ type: 'jsonb' })
  payload: Record<string, unknown>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
