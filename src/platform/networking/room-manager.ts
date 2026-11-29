import { TransportError, type HostEndpoint, type Transport } from './transport';

/** 32 unambiguous symbols: no O/0 or I/1. A power of two, so `byte & 31` is unbiased. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 8;

type RandomBytes = (length: number) => Uint8Array;

const secureRandomBytes: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));

export function generateRoomCode(randomBytes: RandomBytes = secureRandomBytes): string {
  return Array.from(
    randomBytes(ROOM_CODE_LENGTH),
    (byte) => ROOM_CODE_ALPHABET[byte & 31],
  ).join('');
}

/**
 * Cleans up a typed or pasted room code. Returns null when it cannot be a valid code.
 * A room code identifies a session; it is not authentication (the host approves joins).
 */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== ROOM_CODE_LENGTH) return null;
  return [...code].every((char) => ROOM_CODE_ALPHABET.includes(char)) ? code : null;
}

export function peerIdPrefix(gameId: string): string {
  return `onepanfamily-${gameId}-`;
}

export interface OpenRoom {
  code: string;
  endpoint: HostEndpoint;
}

/** Claims a fresh room, generating a new code whenever the chosen one is already taken. */
export async function openRoom(
  transport: Transport,
  options: { attempts?: number; generate?: () => string } = {},
): Promise<OpenRoom> {
  const attempts = options.attempts ?? 5;
  const generate = options.generate ?? generateRoomCode;
  for (let attempt = 0; ; attempt++) {
    const code = generate();
    try {
      return { code, endpoint: await transport.host(code) };
    } catch (error) {
      const collision = error instanceof TransportError && error.code === 'id-taken';
      if (!collision || attempt >= attempts - 1) throw error;
    }
  }
}

export type RoomLifecycle =
  | 'creating'
  | 'waiting-for-player'
  | 'player-connected'
  | 'ready'
  | 'in-progress'
  | 'round-completed'
  | 'disconnected'
  | 'closed';
