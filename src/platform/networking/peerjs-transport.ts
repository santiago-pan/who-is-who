import { Peer, type DataConnection, type PeerOptions } from 'peerjs';
import { backoffDelay } from './reconnection';
import {
  BaseConnection,
  TransportError,
  type Connection,
  type HostEndpoint,
  type Transport,
} from './transport';

export interface PeerJsTransportConfig {
  /** Stable, application-specific prefix for peer IDs, e.g. `onepanfamily-who-is-who-`. */
  idPrefix: string;
  /** Signaling server and ICE configuration. Omit to use the public PeerJS cloud defaults. */
  peerOptions?: PeerOptions;
  connectTimeoutMs?: number;
}

/**
 * Reads optional overrides from Vite env vars so the signaling server and ICE servers
 * stay replaceable without code changes. Never put private TURN credentials here:
 * everything in the frontend bundle is public.
 */
export function peerOptionsFromEnv(env: Record<string, string | undefined>): PeerOptions {
  const options: PeerOptions = {};
  if (env.VITE_PEER_HOST) {
    options.host = env.VITE_PEER_HOST;
    options.port = Number(env.VITE_PEER_PORT ?? 443);
    options.path = env.VITE_PEER_PATH ?? '/';
    options.secure = env.VITE_PEER_SECURE !== 'false';
  }
  if (env.VITE_ICE_SERVERS) {
    try {
      options.config = { iceServers: JSON.parse(env.VITE_ICE_SERVERS) as RTCIceServer[] };
    } catch {
      console.warn('VITE_ICE_SERVERS is not valid JSON; using PeerJS defaults.');
    }
  }
  return options;
}

class PeerConnection extends BaseConnection {
  constructor(
    private readonly dc: DataConnection,
    /** Guests own a Peer per connection and destroy it with the connection. */
    private readonly ownedPeer: Peer | null,
  ) {
    super();
    dc.on('data', (data) => this.receive(data));
    dc.on('close', () => this.remoteClosed());
    dc.on('error', () => this.remoteClosed());
    dc.on('iceStateChanged', (state) => {
      if (state === 'failed' || state === 'closed') this.remoteClosed();
    });
  }

  send(data: unknown): void {
    if (this.isOpen() && this.dc.open) void this.dc.send(data);
  }

  protected teardown(): void {
    this.dc.close();
    this.ownedPeer?.destroy();
  }

  private remoteClosed(): void {
    this.ownedPeer?.destroy();
    this.markClosed();
  }
}

export function createPeerJsTransport(config: PeerJsTransportConfig): Transport {
  const timeoutMs = config.connectTimeoutMs ?? 15_000;
  const options = config.peerOptions ?? {};

  return {
    host(roomCode): Promise<HostEndpoint> {
      return new Promise((resolve, reject) => {
        const peer = new Peer(config.idPrefix + roomCode, options);
        let opened = false;
        let closed = false;
        let attempt = 0;
        let connectionHandler: ((connection: Connection) => void) | null = null;
        let signalingHandler: ((online: boolean) => void) | null = null;

        const timer = setTimeout(() => {
          if (opened) return;
          peer.destroy();
          reject(new TransportError('timeout'));
        }, timeoutMs);

        peer.on('open', () => {
          attempt = 0;
          signalingHandler?.(true);
          if (opened) return;
          opened = true;
          clearTimeout(timer);
          resolve({
            onConnection: (h) => {
              connectionHandler = h;
            },
            onSignaling: (h) => {
              signalingHandler = h;
            },
            close: () => {
              closed = true;
              peer.destroy();
            },
          });
        });

        peer.on('connection', (dc) => {
          dc.on('open', () => connectionHandler?.(new PeerConnection(dc, null)));
        });

        // Losing the signaling socket does not affect an established data channel, but
        // new players (and reconnecting ones) can only reach us while it is up.
        peer.on('disconnected', () => {
          if (closed || peer.destroyed) return;
          signalingHandler?.(false);
          const delay = backoffDelay(attempt++, { baseMs: 1000, maxMs: 15_000 });
          setTimeout(() => {
            if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect();
          }, delay);
        });

        peer.on('error', (error) => {
          if (opened) return;
          clearTimeout(timer);
          peer.destroy();
          reject(
            new TransportError(
              error.type === 'unavailable-id' ? 'id-taken' : 'signaling',
              error.message,
            ),
          );
        });
      });
    },

    join(roomCode): Promise<Connection> {
      return new Promise((resolve, reject) => {
        if (!('RTCPeerConnection' in globalThis)) {
          reject(new TransportError('unsupported'));
          return;
        }
        const peer = new Peer(options);
        let settled = false;
        const settle = (error: TransportError | null, connection?: Connection) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) {
            peer.destroy();
            reject(error);
          } else if (connection) {
            resolve(connection);
          }
        };
        const timer = setTimeout(() => settle(new TransportError('timeout')), timeoutMs);

        peer.on('open', () => {
          const dc = peer.connect(config.idPrefix + roomCode, {
            reliable: true,
            serialization: 'json',
          });
          dc.on('open', () => settle(null, new PeerConnection(dc, peer)));
          dc.on('error', (error) => settle(new TransportError('signaling', error.message)));
        });
        peer.on('error', (error) => {
          settle(
            new TransportError(
              error.type === 'peer-unavailable' ? 'room-not-found' : 'signaling',
              error.message,
            ),
          );
        });
      });
    },
  };
}
