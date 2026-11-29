import {
  BaseConnection,
  TransportError,
  type Connection,
  type HostEndpoint,
  type Transport,
} from './transport';

/**
 * Development/test transport that links tabs of the same browser profile through a
 * BroadcastChannel. No signaling service and no WebRTC, so end-to-end tests are fast
 * and deterministic. It is only reachable in dev builds (see `createTransport`).
 */

type Side = 'host' | 'guest';
type Wire =
  | { t: 'probe' }
  | { t: 'taken' }
  | { t: 'connect'; conn: string }
  | { t: 'accept'; conn: string }
  | { t: 'data'; conn: string; from: Side; data: unknown }
  | { t: 'close'; conn: string; from: Side };

const channelName = (roomCode: string) => `opf-local-room-${roomCode}`;

class LocalConnection extends BaseConnection {
  private readonly listener: (event: MessageEvent<Wire>) => void;
  private readonly onPageHide = () => this.close();

  constructor(
    private readonly channel: BroadcastChannel,
    private readonly conn: string,
    private readonly side: Side,
    private readonly ownsChannel: boolean,
  ) {
    super();
    this.listener = (event) => {
      const msg = event.data;
      if (!('conn' in msg) || msg.conn !== this.conn) return;
      if (msg.t === 'data' && msg.from !== this.side) this.receive(msg.data);
      if (msg.t === 'close' && msg.from !== this.side) {
        this.release();
        this.markClosed();
      }
    };
    channel.addEventListener('message', this.listener);
    window.addEventListener('pagehide', this.onPageHide);
  }

  send(data: unknown): void {
    if (!this.isOpen()) return;
    this.post({ t: 'data', conn: this.conn, from: this.side, data });
  }

  protected teardown(): void {
    this.post({ t: 'close', conn: this.conn, from: this.side });
    this.release();
  }

  private post(msg: Wire): void {
    this.channel.postMessage(msg);
  }

  private release(): void {
    this.channel.removeEventListener('message', this.listener);
    window.removeEventListener('pagehide', this.onPageHide);
    if (this.ownsChannel) this.channel.close();
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createLocalTransport(): Transport {
  return {
    async host(roomCode): Promise<HostEndpoint> {
      const channel = new BroadcastChannel(channelName(roomCode));
      let taken = false;
      let handler: ((connection: Connection) => void) | null = null;
      const connections = new Set<LocalConnection>();

      const probeListener = (event: MessageEvent<Wire>) => {
        if (event.data.t === 'taken') taken = true;
      };
      channel.addEventListener('message', probeListener);
      channel.postMessage({ t: 'probe' } satisfies Wire);
      await wait(120);
      channel.removeEventListener('message', probeListener);
      if (taken) {
        channel.close();
        throw new TransportError('id-taken');
      }

      channel.addEventListener('message', (event: MessageEvent<Wire>) => {
        const msg = event.data;
        if (msg.t === 'probe') channel.postMessage({ t: 'taken' } satisfies Wire);
        if (msg.t === 'connect') {
          const connection = new LocalConnection(channel, msg.conn, 'host', false);
          connections.add(connection);
          channel.postMessage({ t: 'accept', conn: msg.conn } satisfies Wire);
          handler?.(connection);
        }
      });

      return {
        onConnection: (h) => {
          handler = h;
        },
        onSignaling: () => {},
        close: () => {
          connections.forEach((c) => c.close());
          channel.close();
        },
      };
    },

    join(roomCode): Promise<Connection> {
      const channel = new BroadcastChannel(channelName(roomCode));
      const conn = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          channel.close();
          reject(new TransportError('room-not-found'));
        }, 1200);
        const listener = (event: MessageEvent<Wire>) => {
          const msg = event.data;
          if (msg.t !== 'accept' || msg.conn !== conn) return;
          clearTimeout(timer);
          channel.removeEventListener('message', listener);
          resolve(new LocalConnection(channel, conn, 'guest', true));
        };
        channel.addEventListener('message', listener);
        channel.postMessage({ t: 'connect', conn } satisfies Wire);
      });
    },
  };
}
