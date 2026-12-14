import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Everything said at the table: player utterances, narrator and NPC lines, system notes. */
@Entity('transcript_entries')
@Index('ix_transcript_campaign', ['campaignId', 'id'])
export class TranscriptEntry {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @Column({ name: 'turn_id', type: 'uuid' })
  turnId: string;

  @Column({ type: 'int', default: 0 })
  seq: number;

  /** "narrator", an NPC id, "seat:1", "seat:2" or "system". */
  @Column({ type: 'varchar', length: 60 })
  speaker: string;

  @Column({ name: 'speaker_name', type: 'varchar', length: 80 })
  speakerName: string;

  @Column({ type: 'text' })
  text: string;

  @Column({ name: 'audio_url', type: 'text', nullable: true })
  audioUrl: string | null;

  /** creator, play, system: creator lines are kept out of the play context. */
  @Column({ type: 'varchar', length: 20, default: 'play' })
  channel: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
