import { z } from 'zod';
import type { PlayerCommand, PublicState, RuleError } from '../engine/types';
import {
  characterIdSchema,
  commitmentSchema,
  displayNameSchema,
  nonceSchema,
  publicStateSchema,
  questionIdSchema,
} from '../engine/validation';

export const GAME_ID = 'who-is-who';

const resumeTokenSchema = z.string().regex(/^[0-9a-f]{32}$/);

/** In-game commands. Only language-independent IDs travel; text is translated locally. */
export const playerCommandSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('CHARACTER_COMMITMENT'), commitment: commitmentSchema }),
  z.strictObject({ type: z.literal('ASK_QUESTION'), questionId: questionIdSchema }),
  z.strictObject({ type: z.literal('ANSWER_QUESTION'), answer: z.boolean() }),
  z.strictObject({ type: z.literal('END_TURN') }),
  z.strictObject({ type: z.literal('MAKE_GUESS'), characterId: characterIdSchema }),
  z.strictObject({ type: z.literal('GUESS_RESULT'), correct: z.boolean() }),
  z.strictObject({
    type: z.literal('REVEAL_CHARACTER'),
    characterId: characterIdSchema,
    nonce: nonceSchema,
  }),
  z.strictObject({ type: z.literal('REQUEST_REMATCH') }),
]);

export const guestToHostSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('JOIN_REQUEST'), name: displayNameSchema }),
  z.strictObject({ type: z.literal('RESUME_SESSION'), resumeToken: resumeTokenSchema }),
  z.strictObject({ type: z.literal('STATE_SYNC_REQUEST') }),
  z.strictObject({ type: z.literal('LEAVE') }),
  ...playerCommandSchema.options,
]);

export const JOIN_REJECT_REASONS = ['full', 'declined', 'session-expired'] as const;
export type JoinRejectReason = (typeof JOIN_REJECT_REASONS)[number];

export const hostToGuestSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('JOIN_ACCEPTED'),
    resumeToken: resumeTokenSchema,
    state: publicStateSchema,
  }),
  z.strictObject({ type: z.literal('JOIN_REJECTED'), reason: z.enum(JOIN_REJECT_REASONS) }),
  z.strictObject({ type: z.literal('GAME_STATE_UPDATE'), state: publicStateSchema }),
  z.strictObject({ type: z.literal('ROOM_CLOSED') }),
  z.strictObject({ type: z.literal('ERROR'), code: z.string().max(40) }),
]);

export type GuestToHost = z.infer<typeof guestToHostSchema>;
export type HostToGuest = z.infer<typeof hostToGuestSchema>;

export type ConnectionStatus =
  | 'connecting'
  | 'awaiting-approval'
  | 'connected'
  | 'reconnecting'
  | 'signaling-lost'
  | 'room-not-found'
  | 'rejected-full'
  | 'rejected-declined'
  | 'session-expired'
  | 'host-left'
  | 'failed';

export interface SessionListener {
  onState(state: PublicState): void;
  onStatus(status: ConnectionStatus): void;
  /** Host only: a player is asking to join (null clears the request). */
  onJoinRequest?(name: string | null): void;
  onError?(code: RuleError | string): void;
}

/** What the UI needs from either side of the game, host or guest. */
export interface GameSession {
  readonly seat: 'host' | 'guest';
  readonly roomCode: string;
  dispatch(command: PlayerCommand): void;
  leave(): void;
}

export const HEARTBEAT = { intervalMs: 4000, timeoutMs: 14_000 };
