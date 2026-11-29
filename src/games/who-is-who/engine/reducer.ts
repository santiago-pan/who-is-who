import { guard, opponentOf } from './state-machine';
import type { Action, PublicState, ReduceEnv, ReduceResult, Round, RuleError } from './types';
import { commitmentSchema, displayNameSchema, nonceSchema } from './validation';

export function createInitialState(
  roomId: string,
  hostName: string,
  collectionId: string,
): PublicState {
  return {
    roomId,
    revision: 0,
    phase: 'LOBBY',
    players: { host: { name: hostName, connected: true }, guest: null },
    settings: { collectionId, mode: 'guided' },
    round: null,
  };
}

function newRound(number: number, env: ReduceEnv): Round {
  return {
    id: env.newRoundId(),
    number,
    commitments: {},
    turn: env.pickFirstTurn(),
    turnPhase: 'AWAITING_QUESTION',
    pendingQuestion: null,
    pendingGuess: null,
    history: [],
    result: null,
    reveals: {},
    rematch: { host: false, guest: false },
  };
}

const fail = (error: RuleError): ReduceResult => ({ ok: false, error });

/**
 * Deterministic, authoritative game reducer. Runs only on the host. It never sees a
 * secret character before the reveal: answers and guess results are computed by the
 * responding player's own browser and arrive here as plain booleans.
 */
export function reduce(state: PublicState, action: Action, env: ReduceEnv): ReduceResult {
  const next = apply(state, action, env);
  if ('error' in next) return fail(next.error);
  return { ok: true, state: { ...next, revision: state.revision + 1 } };
}

function apply(
  state: PublicState,
  action: Action,
  env: ReduceEnv,
): PublicState | { error: RuleError } {
  if ('by' in action) {
    const error = guard(state, action.type, action.by);
    if (error) return { error };
  }
  const round = state.round;
  const withRound = (patch: Partial<Round>, extra: Partial<PublicState> = {}): PublicState => ({
    ...state,
    ...extra,
    round: { ...(round as Round), ...patch },
  });

  switch (action.type) {
    case 'GUEST_JOINED': {
      if (state.players.guest && state.phase !== 'LOBBY') return { error: 'room_full' };
      const name = displayNameSchema.safeParse(action.name);
      if (!name.success) return { error: 'invalid_payload' };
      return {
        ...state,
        players: { ...state.players, guest: { name: name.data, connected: true } },
      };
    }

    case 'GUEST_REMOVED':
      return {
        ...state,
        phase: 'LOBBY',
        round: null,
        players: { ...state.players, guest: null },
      };

    case 'CONNECTION': {
      const player = state.players[action.seat];
      if (!player || player.connected === action.connected) return { error: 'not_allowed' };
      return {
        ...state,
        players: { ...state.players, [action.seat]: { ...player, connected: action.connected } },
      };
    }

    case 'START_GAME':
      if (!state.players.guest?.connected) return { error: 'not_ready' };
      return { ...state, phase: 'CHARACTER_SELECTION', round: newRound(1, env) };

    case 'CHARACTER_COMMITMENT': {
      if (!round || round.commitments[action.by]) return { error: 'not_allowed' };
      if (!commitmentSchema.safeParse(action.commitment).success) {
        return { error: 'invalid_payload' };
      }
      const commitments = { ...round.commitments, [action.by]: action.commitment };
      const bothReady = Boolean(commitments.host && commitments.guest);
      return withRound({ commitments }, bothReady ? { phase: 'PLAYING' } : {});
    }

    case 'ASK_QUESTION':
      if (!env.isQuestionId(action.questionId)) return { error: 'invalid_payload' };
      return withRound({
        turnPhase: 'AWAITING_ANSWER',
        pendingQuestion: { by: action.by, questionId: action.questionId },
      });

    case 'ANSWER_QUESTION': {
      const pending = round?.pendingQuestion;
      if (!round || !pending) return { error: 'wrong_phase' };
      return withRound({
        turnPhase: 'ELIMINATING',
        pendingQuestion: null,
        history: [
          ...round.history,
          { kind: 'question', by: pending.by, questionId: pending.questionId, answer: action.answer },
        ],
      });
    }

    case 'END_TURN':
      return withRound({ turn: opponentOf(action.by), turnPhase: 'AWAITING_QUESTION' });

    case 'MAKE_GUESS':
      if (!env.isCharacterId(action.characterId)) return { error: 'invalid_payload' };
      return withRound({
        turnPhase: 'AWAITING_GUESS_RESULT',
        pendingGuess: { by: action.by, characterId: action.characterId },
      });

    case 'GUESS_RESULT': {
      const pending = round?.pendingGuess;
      if (!round || !pending) return { error: 'wrong_phase' };
      return withRound(
        {
          pendingGuess: null,
          history: [
            ...round.history,
            {
              kind: 'guess',
              by: pending.by,
              characterId: pending.characterId,
              correct: action.correct,
            },
          ],
          // Default rule: a wrong guess loses the round.
          result: action.correct
            ? { winner: pending.by, reason: 'correct_guess' }
            : { winner: opponentOf(pending.by), reason: 'wrong_guess' },
        },
        { phase: 'ROUND_FINISHED' },
      );
    }

    case 'REVEAL_CHARACTER': {
      if (!round || round.reveals[action.by]) return { error: 'not_allowed' };
      if (!env.isCharacterId(action.characterId) || !nonceSchema.safeParse(action.nonce).success) {
        return { error: 'invalid_payload' };
      }
      return withRound({
        reveals: {
          ...round.reveals,
          [action.by]: { characterId: action.characterId, nonce: action.nonce },
        },
      });
    }

    case 'REQUEST_REMATCH': {
      if (!round || round.rematch[action.by]) return { error: 'not_allowed' };
      const rematch = { ...round.rematch, [action.by]: true };
      if (rematch.host && rematch.guest) {
        return { ...state, phase: 'CHARACTER_SELECTION', round: newRound(round.number + 1, env) };
      }
      return withRound({ rematch });
    }
  }
}
