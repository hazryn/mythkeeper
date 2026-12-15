import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { CreatorDraftView, CreatorStage, SeatNo } from '@mythkeeper/engine';
import { Campaign } from './campaign.entity';
import { Character } from './character.entity';

export interface CreatorState {
  stage: CreatorStage;
  say: string;
  draft: CreatorDraftView;
  /** Short conversation history of the creator interview, for the model. */
  history: { role: 'gm' | 'player'; text: string }[];
  /** The finished hero is still being changed by voice; false until the player says it is ready. Missing on heroes made before this step: they count as ready. */
  ready?: boolean;
}

@Entity('seats')
@Unique('uq_seat_campaign_no', ['campaignId', 'seatNo'])
export class Seat {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'campaign_id', type: 'uuid' })
  campaignId: string;

  @ManyToOne(() => Campaign, (c) => c.seats, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'campaign_id' })
  campaign: Campaign;

  @Column({ name: 'seat_no', type: 'smallint' })
  seatNo: SeatNo;

  @Column({ name: 'player_name', type: 'varchar', length: 60, nullable: true })
  playerName: string | null;

  @Column({ type: 'jsonb', nullable: true })
  creator: CreatorState | null;

  /** The player's recording the hero's cloned voice was made from: its clone and how long it was (transcribed characters), so only a clearly longer one replaces it. */
  @Column({ name: 'voice_sample', type: 'jsonb', nullable: true })
  voiceSample: { cloneId: string; chars: number } | null;

  /** The hero stepped out of the story for now (their player went home): the GM, the fights and the turns leave them out until the table brings them back. */
  @Column({ default: false })
  away: boolean;

  @Column({ name: 'character_id', type: 'uuid', nullable: true })
  characterId: string | null;

  @ManyToOne(() => Character, { nullable: true, onDelete: 'SET NULL', eager: true })
  @JoinColumn({ name: 'character_id' })
  character: Character | null;
}
