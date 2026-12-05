/**
 * Transport abstraction. The game only ever talks to these interfaces, so the
 * signaling provider (PeerJS today) can be replaced without touching game code.
 */

export type TransportErrorCode =
  | 'id-taken'
  | 'room-not-found'
  | 'timeout'
  | 'signaling'
  | 'unsupported';

export class TransportError extends Error {
  constructor(
    readonly code: TransportErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'TransportError';
  }
}

/** A reliable, ordered, bidirectional message pipe between two browsers. */
export interface Connection {
  send(data: unknown): void;
  close(): void;
  isOpen(): boolean;
  /** Messages received before a handler is attached are buffered and replayed. */
  onData(handler: (data: unknown) => void): void;
  onClose(handler: () => void): void;
  /**
   * True when the transport itself detects dead links (the relay does, cheaply). The
   * game then skips its own PING/PONG heartbeat.
   */
  readonly watchesLiveness?: boolean;
}

export interface HostEndpoint {
  onConnection(handler: (connection: Connection) => void): void;
  /** Reports whether the signaling service is reachable (new players can only join while it is). */
  onSignaling(handler: (online: boolean) => void): void;
  close(): void;
}

export interface Transport {
  /** Claims a room. Rejects with `id-taken` when the code is already in use. */
  host(roomCode: string): Promise<HostEndpoint>;
  /** Connects to a room's host. Rejects with `room-not-found` or `timeout`. */
  join(roomCode: string): Promise<Connection>;
}

/** Shared plumbing for Connection implementations: buffering and one-shot close. */
export abstract class BaseConnection implements Connection {
  private dataHandler: ((data: unknown) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private buffer: unknown[] = [];
  private closed = false;

  abstract send(data: unknown): void;
  protected abstract teardown(): void;

  isOpen(): boolean {
    return !this.closed;
  }

  onData(handler: (data: unknown) => void): void {
    this.dataHandler = handler;
    const pending = this.buffer;
    this.buffer = [];
    pending.forEach(handler);
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
    if (this.closed) handler();
  }

  close(): void {
    if (this.closed) return;
    this.teardown();
    this.markClosed();
  }

  protected receive(data: unknown): void {
    if (this.closed) return;
    if (this.dataHandler) this.dataHandler(data);
    else this.buffer.push(data);
  }

  protected markClosed(): void {
    if (this.closed) return;
    this.closed = true;
    this.closeHandler?.();
  }
}
