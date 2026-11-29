import type { Action, Phase, PublicState, RuleError, Seat, TurnPhase } from './types';

export function opponentOf(seat: Seat): Seat {
  return seat === 'host' ? 'guest' : 'host';
}

type Actor = 'active' | 'responder' | 'either' | 'host';

interface Rule {
  phase: Phase;
  turnPhase?: TurnPhase;
  actor: Actor;
}

/**
 * The state machine: for each player action, the only phase (and turn phase) in which
 * it is legal, and who may perform it.
 *
 *   LOBBY → CHARACTER_SELECTION → PLAYING → ROUND_FINISHED → (rematch) CHARACTER_SELECTION
 *
 * Within PLAYING:
 *   AWAITING_QUESTION → AWAITING_ANSWER → ELIMINATING → (END_TURN) AWAITING_QUESTION
 *   AWAITING_QUESTION → AWAITING_GUESS_RESULT → ROUND_FINISHED
 */
const RULES: Partial<Record<Action['type'], Rule>> = {
  START_GAME: { phase: 'LOBBY', actor: 'host' },
  CHARACTER_COMMITMENT: { phase: 'CHARACTER_SELECTION', actor: 'either' },
  ASK_QUESTION: { phase: 'PLAYING', turnPhase: 'AWAITING_QUESTION', actor: 'active' },
  ANSWER_QUESTION: { phase: 'PLAYING', turnPhase: 'AWAITING_ANSWER', actor: 'responder' },
  END_TURN: { phase: 'PLAYING', turnPhase: 'ELIMINATING', actor: 'active' },
  MAKE_GUESS: { phase: 'PLAYING', turnPhase: 'AWAITING_QUESTION', actor: 'active' },
  GUESS_RESULT: { phase: 'PLAYING', turnPhase: 'AWAITING_GUESS_RESULT', actor: 'responder' },
  REVEAL_CHARACTER: { phase: 'ROUND_FINISHED', actor: 'either' },
  REQUEST_REMATCH: { phase: 'ROUND_FINISHED', actor: 'either' },
};

/** Returns why `seat` may not perform `type` right now, or null when the action is legal. */
export function guard(state: PublicState, type: Action['type'], seat: Seat): RuleError | null {
  const rule = RULES[type];
  if (!rule) return null;
  if (state.phase !== rule.phase) return 'wrong_phase';
  if (rule.actor === 'host') return seat === 'host' ? null : 'not_allowed';
  if (rule.phase !== 'PLAYING') return null;

  const round = state.round;
  if (!round) return 'wrong_phase';
  if (rule.turnPhase && round.turnPhase !== rule.turnPhase) return 'wrong_phase';
  if (rule.actor === 'active' && round.turn !== seat) return 'not_your_turn';
  if (rule.actor === 'responder' && round.turn === seat) return 'not_your_turn';
  return null;
}
