import { Campaign } from './campaign.entity';
import { Character } from './character.entity';
import { GameEvent } from './game-event.entity';
import { JournalEntry } from './journal-entry.entity';
import { NpcState } from './npc-state.entity';
import { Seat } from './seat.entity';
import { TranscriptEntry } from './transcript-entry.entity';

export { Campaign, Character, GameEvent, JournalEntry, NpcState, Seat, TranscriptEntry };
export const ENTITIES = [Campaign, Seat, Character, TranscriptEntry, GameEvent, JournalEntry, NpcState];
