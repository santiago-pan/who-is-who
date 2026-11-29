/**
 * Lightweight commit–reveal scheme (Web Crypto).
 *
 * commitment = SHA-256(JSON.stringify([roundId, characterId, nonce]))
 *
 * JSON array encoding is unambiguous: no choice of (roundId, characterId, nonce) can
 * collide with another by shifting characters between fields. This discourages
 * switching characters mid-round; it does not make a browser game cheat-proof.
 */

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomHex(byteLength = 16): string {
  return toHex(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function createCommitment(
  roundId: string,
  characterId: string,
  nonce: string,
): Promise<string> {
  if (!crypto.subtle) {
    throw new Error('Web Crypto is unavailable. Open the game over HTTPS or on localhost.');
  }
  const encoded = new TextEncoder().encode(JSON.stringify([roundId, characterId, nonce]));
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)));
}

export async function verifyCommitment(
  commitment: string,
  roundId: string,
  characterId: string,
  nonce: string,
): Promise<boolean> {
  return (await createCommitment(roundId, characterId, nonce)) === commitment;
}
