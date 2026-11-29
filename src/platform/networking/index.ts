import { peerIdPrefix } from './room-manager';
import type { Transport } from './transport';

/**
 * Builds the production transport (PeerJS / WebRTC), loaded lazily so the home screen
 * does not pay for it.
 *
 * In dev builds only, `?transport=local` selects the BroadcastChannel transport used by
 * the end-to-end tests. `import.meta.env.DEV` is a compile-time constant, so that branch
 * and its module are removed from production bundles.
 */
export async function createTransport(gameId: string): Promise<Transport> {
  if (import.meta.env.DEV) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('transport') === 'local') {
      const { createLocalTransport } = await import('./local-transport');
      return createLocalTransport();
    }
  }
  const { createPeerJsTransport, peerOptionsFromEnv } = await import('./peerjs-transport');
  return createPeerJsTransport({
    idPrefix: peerIdPrefix(gameId),
    peerOptions: peerOptionsFromEnv(import.meta.env),
  });
}
