import type { LoadedCollection } from '../characters';
import { matches } from '../characters/questions';
import { verifyCommitment } from './commitment';
import type { ReduceEnv, Round, Seat } from './types';

export function createReduceEnv(
  loaded: LoadedCollection,
  random: { roundId(): string; coinFlip(): boolean },
): ReduceEnv {
  return {
    newRoundId: random.roundId,
    pickFirstTurn: () => (random.coinFlip() ? 'host' : 'guest'),
    isQuestionId: (id) => loaded.questionById.has(id),
    isCharacterId: (id) => loaded.byId.has(id),
  };
}

export interface Verification {
  /** The revealed character and nonce hash to the commitment made before the round. */
  commitment: boolean;
  /** Every recorded answer and guess result agrees with the revealed character. */
  answers: boolean;
}

/**
 * Checks `seat`'s behaviour for a finished round against the character they revealed.
 * Returns null while that player has not revealed yet.
 */
export async function verifyPlayer(
  round: Round,
  seat: Seat,
  loaded: LoadedCollection,
): Promise<Verification | null> {
  const reveal = round.reveals[seat];
  const commitment = round.commitments[seat];
  if (!reveal || !commitment) return null;

  const character = loaded.byId.get(reveal.characterId);
  if (!character) return { commitment: false, answers: false };

  // `seat` answered the questions and guesses made by the other player.
  const answers = round.history.every((entry) => {
    if (entry.by === seat) return true;
    if (entry.kind === 'guess') return entry.correct === (entry.characterId === character.id);
    const question = loaded.questionById.get(entry.questionId);
    return question ? matches(character, question) === entry.answer : false;
  });

  return {
    commitment: await verifyCommitment(commitment, round.id, reveal.characterId, reveal.nonce),
    answers,
  };
}
