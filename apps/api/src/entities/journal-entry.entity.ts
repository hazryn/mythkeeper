import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('journal_entries')
@Index('ix_journal_campaign', ['campaignId', 'id'])
export class JournalEntry {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  /** "all" or a seat number as text. */
  @Column({ type: 'varchar', length: 4, default: 'all' })
  seat: 'all' | '1' | '2';

  @Column({ type: 'varchar', length: 10 })
  kind: 'clue' | 'quest' | 'note' | 'milestone' | 'chronicle' | 'chapter';

  @Column({ type: 'text' })
  text: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
