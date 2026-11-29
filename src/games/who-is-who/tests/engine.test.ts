import { describe, expect, it } from 'vitest';
import { validateCollection } from '../characters';
import classic from '../characters/classic.json';
import { allQuestions, matches, ruledOut } from '../characters/questions';
import { createCommitment, randomHex, verifyCommitment } from '../engine/commitment';
import { createInitialState, reduce } from '../engine/reducer';
import { verifyPlayer } from '../engine/rules';
import type { Action, PublicState } from '../engine/types';
import { loaded, testEnv } from './harness';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const NONCE = 'c'.repeat(32);

function play(state: PublicState, actions: Action[], env = testEnv()): PublicState {
  return actions.reduce((current, action) => {
    const result = reduce(current, action, env);
    if (!result.ok) throw new Error(`${action.type} rejected: ${result.error}`);
    return result.state;
  }, state);
}

function playing(env = testEnv()): PublicState {
  return play(
    createInitialState('ROOM2345', 'Hana', 'classic'),
    [
    { type: 'GUEST_JOINED', name: 'Gus' },
    { type: 'START_GAME', by: 'host' },
    { type: 'CHARACTER_COMMITMENT', by: 'host', commitment: HASH_A },
    { type: 'CHARACTER_COMMITMENT', by: 'guest', commitment: HASH_B },
    ],
    env,
  );
}

describe('character collection', () => {
  it('passes validation', () => {
    expect(validateCollection(classic)).toEqual([]);
  });

  it('reports duplicate IDs and attribute twins', () => {
    const broken = structuredClone(classic);
    broken.characters[1] = { ...broken.characters[0]!, name: 'Twin' };
    const problems = validateCollection(broken);
    expect(problems.some((p) => p.includes('Duplicate character ID'))).toBe(true);
    expect(problems.some((p) => p.includes('same attributes'))).toBe(true);
  });

  it('gives every question both positive and negative matches', () => {
    expect(loaded.questions).toHaveLength(allQuestions().length);
    for (const question of loaded.questions) {
      const yes = loaded.collection.characters.filter((c) => matches(c, question)).length;
      expect(yes).toBeGreaterThan(1);
      expect(yes).toBeLessThan(loaded.collection.characters.length);
    }
  });

  it('matches questions against attributes and rules out the rest', () => {
    const glasses = loaded.questionById.get('glasses:yes')!;
    const ada = loaded.byId.get('ada')!;
    const bruno = loaded.byId.get('bruno')!;
    expect(matches(ada, glasses)).toBe(true);
    expect(matches(bruno, glasses)).toBe(false);

    const out = ruledOut(loaded.collection, glasses, true);
    expect(out).toContain('bruno');
    expect(out).not.toContain('ada');
    expect(out.length + ruledOut(loaded.collection, glasses, false).length).toBe(24);
  });
});

describe('game reducer', () => {
  it('walks lobby → selection → playing and bumps the revision each step', () => {
    const state = playing();
    expect(state.phase).toBe('PLAYING');
    expect(state.revision).toBe(4);
    expect(state.round).toMatchObject({ number: 1, turn: 'host', turnPhase: 'AWAITING_QUESTION' });
  });

  it('cannot start without a connected guest, and only the host can start', () => {
    const lobby = createInitialState('ROOM2345', 'Hana', 'classic');
    expect(reduce(lobby, { type: 'START_GAME', by: 'host' }, testEnv())).toEqual({
      ok: false,
      error: 'not_ready',
    });
    const seated = play(lobby, [{ type: 'GUEST_JOINED', name: 'Gus' }]);
    expect(reduce(seated, { type: 'START_GAME', by: 'guest' }, testEnv())).toEqual({
      ok: false,
      error: 'not_allowed',
    });
  });

  it('enforces turn order and turn phases', () => {
    const state = playing();
    const env = testEnv();
    const ask: Action = { type: 'ASK_QUESTION', by: 'guest', questionId: 'hat:yes' };
    expect(reduce(state, ask, env)).toEqual({ ok: false, error: 'not_your_turn' });
    expect(reduce(state, { type: 'END_TURN', by: 'host' }, env)).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    // The asker cannot answer their own question.
    const asked = play(state, [{ type: 'ASK_QUESTION', by: 'host', questionId: 'hat:yes' }]);
    expect(reduce(asked, { type: 'ANSWER_QUESTION', by: 'host', answer: true }, env)).toEqual({
      ok: false,
      error: 'not_your_turn',
    });
  });

  it('rejects unknown questions and characters', () => {
    const state = playing();
    const env = testEnv();
    expect(
      reduce(state, { type: 'ASK_QUESTION', by: 'host', questionId: 'shoes:yes' }, env),
    ).toEqual({ ok: false, error: 'invalid_payload' });
    expect(reduce(state, { type: 'MAKE_GUESS', by: 'host', characterId: 'nobody' }, env)).toEqual({
      ok: false,
      error: 'invalid_payload',
    });
  });

  it('runs a question turn and passes the turn', () => {
    const state = play(playing(), [
      { type: 'ASK_QUESTION', by: 'host', questionId: 'hat:yes' },
      { type: 'ANSWER_QUESTION', by: 'guest', answer: false },
      { type: 'END_TURN', by: 'host' },
    ]);
    expect(state.round?.history).toEqual([
      { kind: 'question', by: 'host', questionId: 'hat:yes', answer: false },
    ]);
    expect(state.round).toMatchObject({ turn: 'guest', turnPhase: 'AWAITING_QUESTION' });
  });

  it('a correct guess wins; a wrong guess loses', () => {
    const guessed = play(playing(), [{ type: 'MAKE_GUESS', by: 'host', characterId: 'ada' }]);
    const right = play(guessed, [{ type: 'GUESS_RESULT', by: 'guest', correct: true }]);
    expect(right.phase).toBe('ROUND_FINISHED');
    expect(right.round?.result).toEqual({ winner: 'host', reason: 'correct_guess' });

    const wrong = play(guessed, [{ type: 'GUESS_RESULT', by: 'guest', correct: false }]);
    expect(wrong.round?.result).toEqual({ winner: 'guest', reason: 'wrong_guess' });
  });

  it('accepts one commitment and one reveal per player', () => {
    const selecting = play(createInitialState('ROOM2345', 'Hana', 'classic'), [
      { type: 'GUEST_JOINED', name: 'Gus' },
      { type: 'START_GAME', by: 'host' },
      { type: 'CHARACTER_COMMITMENT', by: 'host', commitment: HASH_A },
    ]);
    const again: Action = { type: 'CHARACTER_COMMITMENT', by: 'host', commitment: HASH_B };
    expect(reduce(selecting, again, testEnv())).toEqual({ ok: false, error: 'not_allowed' });
    const bad: Action = { type: 'CHARACTER_COMMITMENT', by: 'guest', commitment: 'nope' };
    expect(reduce(selecting, bad, testEnv())).toEqual({ ok: false, error: 'invalid_payload' });
  });

  it('starts a new round in the same room once both ask for a rematch', () => {
    const env = testEnv();
    const finished = play(
      playing(env),
      [
        { type: 'MAKE_GUESS', by: 'host', characterId: 'ada' },
        { type: 'GUESS_RESULT', by: 'guest', correct: true },
        { type: 'REVEAL_CHARACTER', by: 'guest', characterId: 'ada', nonce: NONCE },
        { type: 'REQUEST_REMATCH', by: 'guest' },
      ],
      env,
    );
    expect(finished.phase).toBe('ROUND_FINISHED');
    const next = play(finished, [{ type: 'REQUEST_REMATCH', by: 'host' }], env);
    expect(next.phase).toBe('CHARACTER_SELECTION');
    expect(next.roomId).toBe('ROOM2345');
    expect(next.round).toMatchObject({ number: 2, history: [], commitments: {} });
    expect(next.round?.id).not.toBe(finished.round?.id);
  });

  it('keeps the seat for a disconnected guest mid-game and frees the room when they leave', () => {
    const dropped = play(playing(), [{ type: 'CONNECTION', seat: 'guest', connected: false }]);
    expect(dropped.players.guest?.connected).toBe(false);
    expect(reduce(dropped, { type: 'GUEST_JOINED', name: 'Eve' }, testEnv())).toEqual({
      ok: false,
      error: 'room_full',
    });
    const left = play(dropped, [{ type: 'GUEST_REMOVED' }]);
    expect(left).toMatchObject({ phase: 'LOBBY', round: null, players: { guest: null } });
  });
});

describe('commitments', () => {
  it('verifies the committed character and rejects any other', async () => {
    const nonce = randomHex(16);
    const commitment = await createCommitment('round-1', 'ada', nonce);
    expect(commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyCommitment(commitment, 'round-1', 'ada', nonce)).toBe(true);
    expect(await verifyCommitment(commitment, 'round-1', 'bruno', nonce)).toBe(false);
    expect(await verifyCommitment(commitment, 'round-2', 'ada', nonce)).toBe(false);
    expect(await verifyCommitment(commitment, 'round-1', 'ada', randomHex(16))).toBe(false);
  });

  it('uses an encoding that cannot be shifted between fields', async () => {
    expect(await createCommitment('r1', 'ada', 'x')).not.toBe(await createCommitment('r', '1ada', 'x'));
  });

  it('detects a player whose answers contradict the character they reveal', async () => {
    const nonce = randomHex(16);
    const honest = await createCommitment('round-1', 'ada', nonce);
    const base = playing().round!;
    const round = {
      ...base,
      commitments: { ...base.commitments, guest: honest },
      reveals: { guest: { characterId: 'ada', nonce } },
      history: [{ kind: 'question' as const, by: 'host' as const, questionId: 'glasses:yes', answer: true }],
    };
    expect(await verifyPlayer(round, 'guest', loaded)).toEqual({ commitment: true, answers: true });

    const lied = { ...round, history: [{ ...round.history[0]!, answer: false }] };
    expect(await verifyPlayer(lied, 'guest', loaded)).toEqual({ commitment: true, answers: false });

    const swapped = { ...round, reveals: { guest: { characterId: 'chen', nonce } } };
    expect((await verifyPlayer(swapped, 'guest', loaded))?.commitment).toBe(false);
    expect(await verifyPlayer(round, 'host', loaded)).toBeNull();
  });
});
