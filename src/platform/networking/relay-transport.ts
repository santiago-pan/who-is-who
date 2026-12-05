import { backoffDelay } from './reconnection';
import {
  BaseConnection,
  TransportError,
  type Connection,
  type HostEndpoint,
  type Transport,
} from './transport';

/**
 * Transport over the One Pan Family relay (relay/ in the one-pan-games repository): a
 * Cloudflare Worker with one Durable Object per room that passes messages between the
 * host's browser and the guest's. It works on any network, including Wi-Fi that keeps
 * devices from reaching each other. The relay only sees what the game sends anyway:
 * secrets stay in each browser until the reveal, as with the direct connection.
 *
 * Liveness is checked with WebSocket "ping"/"pong", which the relay answers without
 * waking the room, so connections set `watchesLiveness` and the game skips its own
 * heartbeat.
 */

export interface RelayTransportConfig {
  /** Relay base URL, e.g. wss://onepan-games-relay.example.workers.dev */
  url: string;
  gameId: string;
  connectTimeoutMs?: number;
  pingIntervalMs?: number;
  /** Silence longer than this means the link is gone. */
  pingTimeoutMs?: number;
  /** For tests. */
  WebSocketImpl?: typeof WebSocket;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}

type HostEvent =
  | { type: 'players'; ids: string[] }
  | { type: 'joined'; id: string }
  | { type: 'left'; id: string }
  | { type: 'from'; from: string; msg: unknown };
type GuestEvent = { type: 'ready' } | { type: 'msg'; msg: unknown } | { type: 'host-left' };

export function randomRelayId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parse<T>(data: unknown): T | null {
  if (typeof data !== 'string' || data === 'pong') return null;
  try {
    const value = JSON.parse(data) as unknown;
    return value && typeof value === 'object' ? (value as T) : null;
  } catch {
    return null;
  }
}

/**
 * Pings the relay and reports the link as dropped when it goes quiet. Also checks at
 * once when a phone brings the page back from the background, where sockets often die
 * silently.
 */
function watchLiveness(
  ws: WebSocket,
  { intervalMs, timeoutMs }: { intervalMs: number; timeoutMs: number },
  onDead: () => void,
) {
  let lastHeard = Date.now();
  let quickCheck: ReturnType<typeof setTimeout> | null = null;
  const ping = () => {
    if (ws.readyState === WebSocket.OPEN) ws.send('ping');
  };
  const timer = setInterval(() => {
    if (Date.now() - lastHeard > timeoutMs) onDead();
    else ping();
  }, intervalMs);
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    const asked = Date.now();
    ping();
    if (quickCheck) clearTimeout(quickCheck);
    quickCheck = setTimeout(() => {
      if (lastHeard < asked) onDead();
    }, 6000);
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
  return {
    heard: () => {
      lastHeard = Date.now();
    },
    stop: () => {
      clearInterval(timer);
      if (quickCheck) clearTimeout(quickCheck);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    },
  };
}

/** Forgets a socket's handlers and closes it, so a dead link cannot report twice. */
function abandon(ws: WebSocket, code = 1000): void {
  ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
  try {
    ws.close(code);
  } catch {
    // already closed
  }
}

/** The host's view of one guest. */
class GuestLink extends BaseConnection {
  readonly watchesLiveness = true;

  constructor(
    readonly id: string,
    private readonly relay: () => WebSocket | null,
  ) {
    super();
  }

  send(data: unknown): void {
    const ws = this.relay();
    if (this.isOpen() && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ to: this.id, msg: data }));
  }

  deliver(data: unknown): void {
    this.receive(data);
  }

  lost(): void {
    this.markClosed();
  }

  protected teardown(): void {
    const ws = this.relay();
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ close: this.id }));
  }
}

/** The guest's link to the host. */
class HostLink extends BaseConnection {
  readonly watchesLiveness = true;

  constructor(private readonly ws: WebSocket) {
    super();
  }

  send(data: unknown): void {
    if (this.isOpen() && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(data));
  }

  deliver(data: unknown): void {
    this.receive(data);
  }

  lost(): void {
    this.markClosed();
  }

  protected teardown(): void {
    abandon(this.ws);
  }
}

export function createRelayTransport(config: RelayTransportConfig): Transport {
  const WS = config.WebSocketImpl ?? WebSocket;
  const timeoutMs = config.connectTimeoutMs ?? 15_000;
  const liveness = {
    intervalMs: config.pingIntervalMs ?? 15_000,
    timeoutMs: config.pingTimeoutMs ?? 40_000,
  };
  const storage = config.storage ?? globalThis.sessionStorage;
  const base = config.url.replace(/\/$/, '');
  const roomUrl = (code: string, role: 'host' | 'guest', id: string) =>
    `${base}/room/${config.gameId}/${code}?role=${role}&id=${id}`;

  /** The host keeps its relay identity across a page refresh, so it can reclaim its room. */
  const hostIdFor = (code: string) => {
    const key = `relay-host:${config.gameId}:${code}`;
    let id: string | null = null;
    try {
      id = storage.getItem(key);
    } catch {
      // storage unavailable
    }
    if (!id || !/^[a-z0-9]{16,32}$/.test(id)) {
      id = randomRelayId();
      try {
        storage.setItem(key, id);
      } catch {
        // storage unavailable: a refresh will open a new room
      }
    }
    return id;
  };

  return {
    host(code): Promise<HostEndpoint> {
      const hostId = hostIdFor(code);
      return new Promise((resolve, reject) => {
        const guests = new Map<string, GuestLink>();
        const waiting: GuestLink[] = [];
        let connectionHandler: ((connection: Connection) => void) | null = null;
        let signalingHandler: ((online: boolean) => void) | null = null;
        let ws: WebSocket | null = null;
        let opened = false;
        let closed = false;
        let attempt = 0;

        const dropAllGuests = () => {
          for (const guest of guests.values()) guest.lost();
          guests.clear();
        };

        const endpoint: HostEndpoint = {
          onConnection: (handler) => {
            connectionHandler = handler;
            waiting.splice(0).forEach(handler);
          },
          onSignaling: (handler) => {
            signalingHandler = handler;
          },
          close: () => {
            closed = true;
            dropAllGuests();
            if (ws) abandon(ws);
            ws = null;
          },
        };

        const timer = setTimeout(() => {
          if (opened) return;
          closed = true;
          if (ws) abandon(ws);
          reject(new TransportError('timeout'));
        }, timeoutMs);

        const connect = () => {
          const socket = new WS(roomUrl(code, 'host', hostId));
          ws = socket;
          let live: ReturnType<typeof watchLiveness> | null = null;

          // The link to the relay is gone: guests are told and will come back on their own.
          const lostRelay = (closeCode: number) => {
            live?.stop();
            abandon(socket);
            if (ws === socket) ws = null;
            if (closed) return;
            if (!opened) {
              closed = true;
              clearTimeout(timer);
              reject(
                new TransportError(
                  closeCode === 4409 ? 'id-taken' : 'signaling',
                  `relay closed (${closeCode})`,
                ),
              );
              return;
            }
            dropAllGuests();
            signalingHandler?.(false);
            // Replaced by another tab of ours, or the room expired: this tab is done.
            if (closeCode === 4000 || closeCode === 4410) {
              closed = true;
              return;
            }
            setTimeout(() => {
              if (!closed) connect();
            }, backoffDelay(attempt++, { baseMs: 1000, maxMs: 15_000 }));
          };

          socket.onopen = () => {
            live = watchLiveness(socket, liveness, () => lostRelay(4002));
          };
          socket.onclose = (event) => lostRelay(event.code);
          socket.onmessage = (event) => {
            live?.heard();
            const message = parse<HostEvent>(event.data);
            if (!message) return;
            switch (message.type) {
              case 'players':
                attempt = 0;
                if (!opened) {
                  opened = true;
                  clearTimeout(timer);
                  resolve(endpoint);
                } else {
                  signalingHandler?.(true);
                }
                return;
              case 'joined': {
                guests.get(message.id)?.lost();
                const link = new GuestLink(message.id, () => ws);
                guests.set(message.id, link);
                if (connectionHandler) connectionHandler(link);
                else waiting.push(link);
                return;
              }
              case 'left':
                guests.get(message.id)?.lost();
                guests.delete(message.id);
                return;
              case 'from':
                guests.get(message.from)?.deliver(message.msg);
                return;
            }
          };
        };

        connect();
      });
    },

    join(code): Promise<Connection> {
      return new Promise((resolve, reject) => {
        const socket = new WS(roomUrl(code, 'guest', randomRelayId()));
        let link: HostLink | null = null;
        let live: ReturnType<typeof watchLiveness> | null = null;

        const timer = setTimeout(() => {
          if (link) return;
          live?.stop();
          abandon(socket);
          reject(new TransportError('timeout'));
        }, timeoutMs);

        const lost = (closeCode: number) => {
          live?.stop();
          clearTimeout(timer);
          abandon(socket);
          if (link) {
            link.lost();
            return;
          }
          reject(
            new TransportError(
              closeCode === 4404 ? 'room-not-found' : 'signaling',
              `relay closed (${closeCode})`,
            ),
          );
        };

        socket.onopen = () => {
          live = watchLiveness(socket, liveness, () => lost(4002));
        };
        socket.onclose = (event) => lost(event.code);
        socket.onmessage = (event) => {
          live?.heard();
          const message = parse<GuestEvent>(event.data);
          if (!message) return;
          if (message.type === 'ready' && !link) {
            clearTimeout(timer);
            link = new HostLink(socket);
            resolve(link);
          } else if (message.type === 'msg') {
            link?.deliver(message.msg);
          } else if (message.type === 'host-left') {
            lost(4404);
          }
        };
      });
    },
  };
}
