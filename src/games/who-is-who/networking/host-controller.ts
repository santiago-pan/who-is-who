import { Channel } from '../../../platform/networking/protocol';
import { openRoom } from '../../../platform/networking/room-manager';
import type { Connection, HostEndpoint, Transport } from '../../../platform/networking/transport';
import { getCollection } from '../characters';
import { randomHex } from '../engine/commitment';
import { createInitialState, reduce } from '../engine/reducer';
import { createReduceEnv } from '../engine/rules';
import type { Action, PlayerCommand, PublicState, ReduceEnv } from '../engine/types';
import {
  guestToHostSchema,
  HEARTBEAT,
  type GameSession,
  type GuestToHost,
  type HostToGuest,
  type JoinRejectReason,
  type SessionListener,
} from './messages';

type GuestChannel = Channel<GuestToHost, HostToGuest>;

/** Everything the host needs to survive a page refresh. Kept in sessionStorage only. */
export interface HostSnapshot {
  state: PublicState;
  guestToken: string | null;
}

export interface HostRandom {
  roundId(): string;
  coinFlip(): boolean;
  token(): string;
}

const secureRandom: HostRandom = {
  roundId: () => randomHex(8),
  coinFlip: () => (crypto.getRandomValues(new Uint8Array(1))[0] ?? 0) < 128,
  token: () => randomHex(16),
};

interface HostOptions {
  transport: Transport;
  listener: SessionListener;
  onSnapshot?: (snapshot: HostSnapshot) => void;
  random?: HostRandom;
}

/**
 * The authoritative coordinator. Owns the public state, validates every command
 * against the state machine, assigns revisions and broadcasts the result.
 *
 * It never learns the guest's secret character: the guest's browser answers questions
 * and judges guesses itself, and only reveals its character once the round is over.
 */
export class HostController implements GameSession {
  readonly seat = 'host' as const;
  private guest: GuestChannel | null = null;
  private pending: { channel: GuestChannel; name: string } | null = null;
  private closed = false;

  private constructor(
    readonly roomCode: string,
    private readonly endpoint: HostEndpoint,
    private state: PublicState,
    private guestToken: string | null,
    private readonly env: ReduceEnv,
    private readonly random: HostRandom,
    private readonly options: HostOptions,
  ) {
    endpoint.onConnection((connection) => this.accept(connection));
    endpoint.onSignaling((online) =>
      options.listener.onStatus(online ? 'connected' : 'signaling-lost'),
    );
    this.publish();
    options.listener.onStatus('connected');
  }

  static async create(
    options: HostOptions & { name: string; collectionId: string },
  ): Promise<HostController> {
    const random = options.random ?? secureRandom;
    const { code, endpoint } = await openRoom(options.transport);
    const env = createReduceEnv(getCollection(options.collectionId), random);
    const state = createInitialState(code, options.name, options.collectionId);
    return new HostController(code, endpoint, state, null, env, random, options);
  }

  /** Re-opens the same room after a host page refresh. The guest reconnects with its resume token. */
  static async restore(options: HostOptions & { snapshot: HostSnapshot }): Promise<HostController> {
    const random = options.random ?? secureRandom;
    const { snapshot } = options;
    const code = snapshot.state.roomId;
    const endpoint = await options.transport.host(code);
    const env = createReduceEnv(getCollection(snapshot.state.settings.collectionId), random);
    const guest = snapshot.state.players.guest;
    const state: PublicState = {
      ...snapshot.state,
      revision: snapshot.state.revision + 1,
      players: {
        host: { ...snapshot.state.players.host, connected: true },
        guest: guest ? { ...guest, connected: false } : null,
      },
    };
    return new HostController(code, endpoint, state, snapshot.guestToken, env, random, options);
  }

  // -- Local (host player) API ------------------------------------------------

  dispatch(command: PlayerCommand): void {
    this.apply({ ...command, by: 'host' });
  }

  startGame(): void {
    this.apply({ type: 'START_GAME', by: 'host' });
  }

  approveJoin(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.options.listener.onJoinRequest?.(null);
    if (!this.apply({ type: 'GUEST_JOINED', name: pending.name }, false)) {
      this.reject(pending.channel, 'full');
      return;
    }
    this.guest?.close();
    this.guest = pending.channel;
    this.guestToken = this.random.token();
    this.guest.send({ type: 'JOIN_ACCEPTED', resumeToken: this.guestToken, state: this.state });
    this.guest.startHeartbeat(HEARTBEAT);
    this.publish();
  }

  declineJoin(): void {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.options.listener.onJoinRequest?.(null);
    this.reject(pending.channel, 'declined');
  }

  leave(): void {
    if (this.closed) return;
    this.closed = true;
    this.guest?.send({ type: 'ROOM_CLOSED' });
    if (this.pending) this.reject(this.pending.channel, 'declined');
    const guest = this.guest;
    // Give the farewell a moment to flush before tearing the connection down.
    setTimeout(() => {
      guest?.close();
      this.endpoint.close();
    }, 250);
  }

  // -- Connections ------------------------------------------------------------

  private accept(connection: Connection): void {
    if (this.closed) return connection.close();
    let greeted = false;
    const channel: GuestChannel = new Channel(connection, {
      roomId: this.roomCode,
      incoming: guestToHostSchema,
      getRoundId: () => this.state.round?.id ?? null,
      onMessage: (message, meta) => {
        if (channel === this.guest) return this.onGuestMessage(message, meta.roundId);
        if (greeted) return;
        greeted = true;
        clearTimeout(silence);
        this.onGreeting(channel, message);
      },
      onClose: () => {
        clearTimeout(silence);
        this.onChannelClosed(channel);
      },
    });
    // A connection that never introduces itself is dropped.
    const silence = setTimeout(() => {
      if (!greeted) channel.close();
    }, 10_000);
  }

  private onGreeting(channel: GuestChannel, message: GuestToHost): void {
    const guest = this.state.players.guest;

    if (message.type === 'RESUME_SESSION') {
      if (!guest || !this.guestToken || message.resumeToken !== this.guestToken) {
        return this.reject(channel, 'session-expired');
      }
      const previous = this.guest;
      this.guest = channel;
      previous?.close();
      if (!guest.connected) this.apply({ type: 'CONNECTION', seat: 'guest', connected: true }, false);
      channel.send({ type: 'JOIN_ACCEPTED', resumeToken: this.guestToken, state: this.state });
      channel.startHeartbeat(HEARTBEAT);
      this.publish();
      return;
    }

    if (message.type === 'JOIN_REQUEST') {
      // Two players per room. A seat stays reserved for a disconnected guest once a
      // game is under way, because only that guest holds the matching secret.
      const seatTaken = guest !== null && (guest.connected || this.state.phase !== 'LOBBY');
      if (seatTaken || this.pending) return this.reject(channel, 'full');
      this.pending = { channel, name: message.name };
      this.options.listener.onJoinRequest?.(message.name);
      return;
    }

    channel.close();
  }

  private onGuestMessage(message: GuestToHost, roundId: string | null): void {
    switch (message.type) {
      case 'JOIN_REQUEST':
      case 'RESUME_SESSION':
        return;
      case 'STATE_SYNC_REQUEST':
        this.guest?.send({ type: 'GAME_STATE_UPDATE', state: this.state });
        return;
      case 'LEAVE': {
        const channel = this.guest;
        this.guest = null;
        this.guestToken = null;
        channel?.close();
        this.apply({ type: 'GUEST_REMOVED' });
        return;
      }
      default: {
        // Commands stamped with another round are stale (e.g. sent just before a rematch began).
        if (roundId !== (this.state.round?.id ?? null)) {
          this.guest?.send({ type: 'ERROR', code: 'stale_round' });
          this.guest?.send({ type: 'GAME_STATE_UPDATE', state: this.state });
          return;
        }
        this.apply({ ...message, by: 'guest' });
      }
    }
  }

  private onChannelClosed(channel: GuestChannel): void {
    if (this.pending?.channel === channel) {
      this.pending = null;
      this.options.listener.onJoinRequest?.(null);
    }
    if (this.guest === channel) {
      this.guest = null;
      if (this.closed) return;
      if (this.state.phase === 'LOBBY') {
        // Nothing to resume before a game starts: free the seat.
        this.guestToken = null;
        this.apply({ type: 'GUEST_REMOVED' });
      } else {
        this.apply({ type: 'CONNECTION', seat: 'guest', connected: false });
      }
    }
  }

  private reject(channel: GuestChannel, reason: JoinRejectReason): void {
    channel.send({ type: 'JOIN_REJECTED', reason });
    setTimeout(() => channel.close(), 250);
  }

  // -- State ------------------------------------------------------------------

  private apply(action: Action, publish = true): boolean {
    if (this.closed) return false;
    const result = reduce(this.state, action, this.env);
    if (!result.ok) {
      if ('by' in action && action.by === 'guest') {
        this.guest?.send({ type: 'ERROR', code: result.error });
        this.guest?.send({ type: 'GAME_STATE_UPDATE', state: this.state });
      } else if ('by' in action) {
        this.options.listener.onError?.(result.error);
      }
      return false;
    }
    this.state = result.state;
    if (publish) this.publish();
    return true;
  }

  private publish(): void {
    this.options.onSnapshot?.({ state: this.state, guestToken: this.guestToken });
    this.options.listener.onState(this.state);
    this.guest?.send({ type: 'GAME_STATE_UPDATE', state: this.state });
  }
}
