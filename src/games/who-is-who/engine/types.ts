import type { z } from 'zod';
import type {
  attributesSchema,
  characterSchema,
  collectionSchema,
  publicStateSchema,
  revealSchema,
  PHASES,
  TURN_PHASES,
} from './validation';

export type Attributes = z.infer<typeof attributesSchema>;
export type AttributeKey = keyof Attributes;
export type Character = z.infer<typeof characterSchema>;
export type Collection = z.infer<typeof collectionSchema>;

export type Seat = 'host' | 'guest';
export type Phase = (typeof PHASES)[number];
export type TurnPhase = (typeof TURN_PHASES)[number];

export type PublicState = z.infer<typeof publicStateSchema>;
export type Round = NonNullable<PublicState['round']>;
export type HistoryEntry = Round['history'][number];
export type Reveal = z.infer<typeof revealSchema>;

/** Commands a player can issue. The acting seat is attached by the host from the connection. */
export type PlayerCommand =
  | { type: 'CHARACTER_COMMITMENT'; commitment: string }
  | { type: 'ASK_QUESTION'; questionId: string }
  | { type: 'ANSWER_QUESTION'; answer: boolean }
  | { type: 'END_TURN' }
  | { type: 'MAKE_GUESS'; characterId: string }
  | { type: 'GUESS_RESULT'; correct: boolean }
  | { type: 'REVEAL_CHARACTER'; characterId: string; nonce: string }
  | { type: 'REQUEST_REMATCH' };

export type Action =
  | (PlayerCommand & { by: Seat })
  | { type: 'START_GAME'; by: Seat }
  | { type: 'GUEST_JOINED'; name: string }
  | { type: 'GUEST_REMOVED' }
  | { type: 'CONNECTION'; seat: Seat; connected: boolean };

export type RuleError =
  | 'wrong_phase'
  | 'not_your_turn'
  | 'not_allowed'
  | 'invalid_payload'
  | 'not_ready'
  | 'room_full';

export type ReduceResult = { ok: true; state: PublicState } | { ok: false; error: RuleError };

/** Injected sources of non-determinism and collection facts, so the reducer stays pure. */
export interface ReduceEnv {
  newRoundId(): string;
  pickFirstTurn(): Seat;
  isQuestionId(id: string): boolean;
  isCharacterId(id: string): boolean;
}
