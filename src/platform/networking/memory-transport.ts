import {
  BaseConnection,
  TransportError,
  type Connection,
  type HostEndpoint,
  type Transport,
} from './transport';

class MemoryConnection extends BaseConnection {
  peer: MemoryConnection | null = null;

  send(data: unknown): void {
    if (!this.isOpen()) return;
    // Clone through JSON so tests exercise the same serialization as the real channel.
    const copy: unknown = JSON.parse(JSON.stringify(data));
    const peer = this.peer;
    queueMicrotask(() => peer?.deliver(copy));
  }

  deliver(data: unknown): void {
    this.receive(data);
  }

  /** Simulates the network dropping: both ends observe a close. */
  protected teardown(): void {
    const peer = this.peer;
    this.peer = null;
    queueMicrotask(() => peer?.remoteClosed());
  }

  remoteClosed(): void {
    this.peer = null;
    this.markClosed();
  }
}

/**
 * In-process network for deterministic tests. Every transport created from the same
 * MemoryNetwork can reach rooms hosted on it.
 */
export class MemoryNetwork {
  private rooms = new Map<string, (connection: Connection) => void>();
  /** Every connection pair ever opened, newest last, so tests can cut the wire. */
  readonly links: Array<{ host: Connection; guest: Connection }> = [];

  transport(): Transport {
    return {
      host: async (roomCode) => {
        if (this.rooms.has(roomCode)) throw new TransportError('id-taken');
        let handler: ((connection: Connection) => void) | null = null;
        this.rooms.set(roomCode, (connection) => handler?.(connection));
        const endpoint: HostEndpoint = {
          onConnection: (h) => {
            handler = h;
          },
          onSignaling: () => {},
          close: () => {
            this.rooms.delete(roomCode);
          },
        };
        return endpoint;
      },
      join: async (roomCode) => {
        const accept = this.rooms.get(roomCode);
        if (!accept) throw new TransportError('room-not-found');
        const guest = new MemoryConnection();
        const host = new MemoryConnection();
        guest.peer = host;
        host.peer = guest;
        this.links.push({ host, guest });
        accept(host);
        return guest;
      },
    };
  }
}
