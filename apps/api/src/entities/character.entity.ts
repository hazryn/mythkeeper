import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { CharacterSheet } from '@mythkeeper/engine';

/** A hero. Lives outside campaigns, so the same hero can continue in the next campaign. */
@Entity('characters')
export class Character {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'ruleset_id' })
  rulesetId: string;

  @Column({ name: 'world_id' })
  worldId: string;

  @Column()
  name: string;

  @Column({ type: 'jsonb' })
  sheet: CharacterSheet;

  @Column({ type: 'text', nullable: true })
  portrait: string | null;

  @Column({ name: 'portrait_prompt', type: 'text', default: '' })
  portraitPrompt: string;

  @Column({ name: 'portrait_pending', default: false })
  portraitPending: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
