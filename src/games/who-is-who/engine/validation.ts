import { z } from 'zod';

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

export const GENDERS = ['female', 'male'] as const;
export const HAIR_COLORS = ['black', 'brown', 'blonde', 'red', 'gray'] as const;
export const HAIR_STYLES = ['short', 'long', 'curly'] as const;
export const EYE_COLORS = ['brown', 'blue', 'green'] as const;
export const FACIAL_HAIR = ['none', 'mustache', 'beard'] as const;
export const CLOTHING_COLORS = ['red', 'blue', 'green', 'yellow', 'purple'] as const;

export const COLLECTION_SIZE = 24;

const idSchema = z.string().regex(/^[a-z0-9-]{1,32}$/);

export const attributesSchema = z.strictObject({
  gender: z.enum(GENDERS),
  hairColor: z.enum(HAIR_COLORS),
  hairStyle: z.enum(HAIR_STYLES),
  eyeColor: z.enum(EYE_COLORS),
  glasses: z.boolean(),
  hat: z.boolean(),
  facialHair: z.enum(FACIAL_HAIR),
  freckles: z.boolean(),
  earrings: z.boolean(),
  clothingColor: z.enum(CLOTHING_COLORS),
});

export const characterSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(24),
  /** Visual variety only; never used in questions. */
  skinTone: z.number().int().min(1).max(4),
  attributes: attributesSchema,
});

export const collectionSchema = z.strictObject({
  id: idSchema,
  characters: z.array(characterSchema).length(COLLECTION_SIZE),
});

// ---------------------------------------------------------------------------
// Public game state (the only game state that ever crosses the network)
// ---------------------------------------------------------------------------

export const seatSchema = z.enum(['host', 'guest']);
export const displayNameSchema = z.string().trim().min(1).max(20);
export const questionIdSchema = z.string().regex(/^[a-zA-Z]{1,24}:[a-z]{1,16}$/);
export const commitmentSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const nonceSchema = z.string().regex(/^[0-9a-f]{32}$/);
export const characterIdSchema = idSchema;

export const PHASES = ['LOBBY', 'CHARACTER_SELECTION', 'PLAYING', 'ROUND_FINISHED'] as const;
export const TURN_PHASES = [
  'AWAITING_QUESTION',
  'AWAITING_ANSWER',
  'ELIMINATING',
  'AWAITING_GUESS_RESULT',
] as const;

const playerSchema = z.strictObject({ name: displayNameSchema, connected: z.boolean() });

const historyEntrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('question'),
    by: seatSchema,
    questionId: questionIdSchema,
    answer: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('guess'),
    by: seatSchema,
    characterId: characterIdSchema,
    correct: z.boolean(),
  }),
]);

export const revealSchema = z.strictObject({ characterId: characterIdSchema, nonce: nonceSchema });

const roundSchema = z.strictObject({
  id: z.string().min(1).max(40),
  number: z.number().int().positive(),
  commitments: z.strictObject({
    host: commitmentSchema.optional(),
    guest: commitmentSchema.optional(),
  }),
  turn: seatSchema,
  turnPhase: z.enum(TURN_PHASES),
  pendingQuestion: z.strictObject({ by: seatSchema, questionId: questionIdSchema }).nullable(),
  pendingGuess: z.strictObject({ by: seatSchema, characterId: characterIdSchema }).nullable(),
  history: z.array(historyEntrySchema).max(300),
  result: z
    .strictObject({ winner: seatSchema, reason: z.enum(['correct_guess', 'wrong_guess']) })
    .nullable(),
  reveals: z.strictObject({ host: revealSchema.optional(), guest: revealSchema.optional() }),
  rematch: z.strictObject({ host: z.boolean(), guest: z.boolean() }),
});

export const publicStateSchema = z.strictObject({
  roomId: z.string().min(1).max(16),
  revision: z.number().int().nonnegative(),
  phase: z.enum(PHASES),
  players: z.strictObject({ host: playerSchema, guest: playerSchema.nullable() }),
  settings: z.strictObject({ collectionId: idSchema, mode: z.enum(['guided']) }),
  round: roundSchema.nullable(),
});
