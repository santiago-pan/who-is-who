import { Channel } from '../../../platform/networking/protocol';
import {
  RetryCancelledError,
  retryWithBackoff,
  type RetryOptions,
} from '../../../platform/networking/reconnection';
import { TransportError, type Connection, type Transport } from '../../../platform/networking/transport';
import type { PlayerCommand, PublicState } from '../engine/types';
import {
  HEARTBEAT,
  hostToGuestSchema,
  type ConnectionStatus,
  type GameSession,
  type GuestToHost,
  type HostToGuest,
  type SessionListener,
} from './messages';

type HostChannel = Channel<HostToGuest, GuestToHost>;

export const RECONNECT: RetryOptions = { attempts: 7, baseMs: 800, maxMs: 10_000 };

interface ClientOptions {
  transport: Transport;
  roomCode: string;
  name: string;
  listener: SessionListener;
  /** Present when resuming a session after a refresh. */
  resumeToken?: string | null;
  onResumeToken?: (token: string) => void;
  reconnect?: RetryOptions;
}

const TERMINAL: Record<string, ConnectionStatus> = {
  full: 'rejected-full',
  declined: 'rejected-declined',
  'session-expired': 'session-expired',
};

/**
 * The guest's side of the game: sends commands to the host and mirrors the public state
 * the host publishes. Reconnects with bounded exponential backoff when the link drops.
 */
export class ClientController implements GameSession {
  readonly seat = 'guest' as const;
  readonly roomCode: string;
  private channel: HostChannel | null = null;
  private state: PublicState | null = null;
  private resumeToken: string | null;
  private stopped = false;
  private connecting = false;

  constructor(private readonly options: ClientOptions) {
    this.roomCode = options.roomCode;
    this.resumeToken = options.resumeToken ?? null;
  }

  /** Opens (or re-opens) the connection. */
  async connect(): Promise<void> {
    if (this.connecting || this.stopped) return;
    this.connecting = true;
    const resuming = this.resumeToken !== null;
    this.setStatus(resuming ? 'reconnecting' : 'connecting');
    try {
      const connection = await retryWithBackoff(
        () => this.options.transport.join(this.roomCode),
        {
          ...(this.options.reconnect ?? RECONNECT),
          // A brand-new join to a room that does not exist will not start existing.
          // While resuming, the host may simply be refreshing its page: keep trying.
          attempts: resuming ? (this.options.reconnect ?? RECONNECT).attempts : 2,
          shouldRetry: (error) =>
            resuming || !(error instanceof TransportError && error.code === 'room-not-found'),
          isCancelled: () => this.stopped,
        },
      );
      if (this.stopped) return connection.close();
      this.attach(connection);
    } catch (error) {
      if (error instanceof RetryCancelledError || this.stopped) return;
      const notFound = error instanceof TransportError && error.code === 'room-not-found';
      this.setStatus(notFound ? (resuming ? 'host-left' : 'room-not-found') : 'failed');
    } finally {
      this.connecting = false;
    }
  }

  dispatch(command: PlayerCommand): void {
    this.channel?.send(command);
  }

  /** Called when the page becomes visible again: mobile browsers suspend background tabs. */
  checkConnection(): void {
    if (this.stopped) return;
    if (this.channel?.isOpen()) this.channel.send({ type: 'STATE_SYNC_REQUEST' });
    else if (this.resumeToken) void this.connect();
  }

  leave(): void {
    if (this.stopped) return;
    this.stopped = true;
    const channel = this.channel;
    this.channel = null;
    channel?.send({ type: 'LEAVE' });
    setTimeout(() => channel?.close(), 250);
  }

  private attach(connection: Connection): void {
    const channel: HostChannel = new Channel(connection, {
      roomId: this.roomCode,
      incoming: hostToGuestSchema,
      getRoundId: () => this.state?.round?.id ?? null,
      onMessage: (message) => this.onMessage(channel, message),
      onClose: () => {
        if (this.channel !== channel) return;
        this.channel = null;
        // Unexpected loss: try to get back in if we had been admitted.
        if (this.stopped) return;
        if (this.resumeToken) void this.connect();
        else this.setStatus('failed');
      },
    });
    this.channel = channel;
    if (this.resumeToken) {
      channel.send({ type: 'RESUME_SESSION', resumeToken: this.resumeToken });
    } else {
      channel.send({ type: 'JOIN_REQUEST', name: this.options.name });
      this.setStatus('awaiting-approval');
    }
  }

  private onMessage(channel: HostChannel, message: HostToGuest): void {
    switch (message.type) {
      case 'JOIN_ACCEPTED':
        this.resumeToken = message.resumeToken;
        this.options.onResumeToken?.(message.resumeToken);
        channel.startHeartbeat(HEARTBEAT);
        // Status first: listeners treat "connected" as the cue that commands can flow again.
        this.setStatus('connected');
        this.acceptState(message.state, true);
        return;
      case 'GAME_STATE_UPDATE':
        this.acceptState(message.state, false);
        return;
      case 'JOIN_REJECTED':
        this.terminate(TERMINAL[message.reason] ?? 'failed');
        return;
      case 'ROOM_CLOSED':
        this.terminate('host-left');
        return;
      case 'ERROR':
        this.options.listener.onError?.(message.code);
        return;
    }
  }

  private acceptState(state: PublicState, force: boolean): void {
    if (state.roomId !== this.roomCode) return;
    // The host assigns revisions; anything not newer than what we have is stale.
    if (!force && this.state && state.revision <= this.state.revision) return;
    this.state = state;
    this.options.listener.onState(state);
  }

  private terminate(status: ConnectionStatus): void {
    this.stopped = true;
    this.resumeToken = null;
    const channel = this.channel;
    this.channel = null;
    channel?.close();
    this.setStatus(status);
  }

  private setStatus(status: ConnectionStatus): void {
    this.options.listener.onStatus(status);
  }
}
