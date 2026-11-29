import type { LoadedCollection } from '../characters';
import { matches, ruledOut } from '../characters/questions';
import { createCommitment, randomHex } from '../engine/commitment';
import type { PlayerCommand, PublicState, Seat } from '../engine/types';

/**
 * Private state: lives only in this browser (and its sessionStorage). It is never
 * sent to the opponent; the secret and nonce are revealed once the round is over.
 */
export interface PrivateState {
  roundId: string | null;
  secretId: string | null;
  nonce: string | null;
  commitment: string | null;
  eliminated: string[];
  /** How many history entries have already been processed for auto-elimination. */
  historySeen: number;
}

export const EMPTY_PRIVATE: PrivateState = {
  roundId: null,
  secretId: null,
  nonce: null,
  commitment: null,
  eliminated: [],
  historySeen: 0,
};

interface LocalPlayerOptions {
  seat: Seat;
  loaded: LoadedCollection;
  send: (command: PlayerCommand) => void;
  onChange: (state: PrivateState) => void;
  autoEliminate: () => boolean;
  initial?: PrivateState;
}

/**
 * The local player's half of the protocol. Holds the secret character and the
 * elimination board, and performs the duties only this browser can perform:
 * answering guided questions, judging the opponent's guess and revealing at the end.
 */
export class LocalPlayer {
  private state: PrivateState;
  /** Duties already performed, so a repeated state update does not repeat them. */
  private done = new Set<string>();

  constructor(private readonly options: LocalPlayerOptions) {
    this.state = options.initial ?? EMPTY_PRIVATE;
  }

  get private(): PrivateState {
    return this.state;
  }

  /** After a reconnect, earlier sends may have been lost: allow every duty to run again. */
  resetDuties(): void {
    this.done.clear();
  }

  async chooseSecret(roundId: string, characterId: string): Promise<void> {
    if (this.state.roundId !== roundId || this.state.secretId) return;
    if (!this.options.loaded.byId.has(characterId)) return;
    const nonce = randomHex(16);
    const commitment = await createCommitment(roundId, characterId, nonce);
    if (this.state.roundId !== roundId || this.state.secretId) return;
    this.update({ secretId: characterId, nonce, commitment });
    this.once(`commit:${roundId}`, { type: 'CHARACTER_COMMITMENT', commitment });
  }

  toggleEliminated(characterId: string): void {
    const eliminated = this.state.eliminated.includes(characterId)
      ? this.state.eliminated.filter((id) => id !== characterId)
      : [...this.state.eliminated, characterId];
    this.update({ eliminated });
  }

  /** React to a new public state from the host. */
  onState(state: PublicState): void {
    const round = state.round;
    const { seat, loaded } = this.options;

    if ((round?.id ?? null) !== this.state.roundId) {
      this.done.clear();
      this.state = { ...EMPTY_PRIVATE, roundId: round?.id ?? null };
      this.options.onChange(this.state);
    }
    if (!round) return;

    const { secretId, nonce, commitment } = this.state;
    const secret = secretId ? loaded.byId.get(secretId) : undefined;

    if (state.phase === 'CHARACTER_SELECTION' && commitment && !round.commitments[seat]) {
      this.once(`commit:${round.id}`, { type: 'CHARACTER_COMMITMENT', commitment });
    }

    if (state.phase === 'PLAYING' && secret) {
      const turnKey = `${round.id}:${round.history.length}`;
      const question = round.pendingQuestion;
      if (round.turnPhase === 'AWAITING_ANSWER' && question && question.by !== seat) {
        const asked = loaded.questionById.get(question.questionId);
        if (asked) {
          this.once(`answer:${turnKey}`, {
            type: 'ANSWER_QUESTION',
            answer: matches(secret, asked),
          });
        }
      }
      const guess = round.pendingGuess;
      if (round.turnPhase === 'AWAITING_GUESS_RESULT' && guess && guess.by !== seat) {
        this.once(`judge:${turnKey}`, {
          type: 'GUESS_RESULT',
          correct: guess.characterId === secret.id,
        });
      }
    }

    if (state.phase === 'ROUND_FINISHED' && secretId && nonce && !round.reveals[seat]) {
      this.once(`reveal:${round.id}`, { type: 'REVEAL_CHARACTER', characterId: secretId, nonce });
    }

    this.autoEliminate(state);
  }

  private autoEliminate(state: PublicState): void {
    const round = state.round;
    if (!round || round.history.length <= this.state.historySeen) return;
    const fresh = round.history.slice(this.state.historySeen);
    let eliminated = this.state.eliminated;
    if (this.options.autoEliminate()) {
      for (const entry of fresh) {
        if (entry.kind !== 'question' || entry.by !== this.options.seat) continue;
        const question = this.options.loaded.questionById.get(entry.questionId);
        if (!question) continue;
        const out = ruledOut(this.options.loaded.collection, question, entry.answer);
        eliminated = [...new Set([...eliminated, ...out])];
      }
    }
    this.update({ eliminated, historySeen: round.history.length });
  }

  private once(key: string, command: PlayerCommand): void {
    if (this.done.has(key)) return;
    this.done.add(key);
    this.options.send(command);
  }

  private update(patch: Partial<PrivateState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onChange(this.state);
  }
}
