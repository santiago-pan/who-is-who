import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildInvitationUrl, readInvitation } from '../invitations/invitation-url';
import { MemoryNetwork } from './memory-transport';
import { Channel, MAX_MESSAGE_CHARS, PROTOCOL_VERSION, type RejectReason } from './protocol';
import { backoffDelay, retryWithBackoff } from './reconnection';
import {
  generateRoomCode,
  normalizeRoomCode,
  openRoom,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from './room-manager';
import { TransportError, type Connection } from './transport';

describe('room codes', () => {
  it('generates 8 characters from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect([...code].every((c) => ROOM_CODE_ALPHABET.includes(c))).toBe(true);
      expect(code).not.toMatch(/[O0I1]/);
    }
  });

  it('maps random bytes onto the alphabet without bias', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    const code = generateRoomCode(() => Uint8Array.from([0, 31, 32, 63, 255, 1, 2, 3]));
    expect(code).toBe('A9A99BCD');
  });

  it('normalizes typed codes and rejects impossible ones', () => {
    expect(normalizeRoomCode(' k7x9-2bqm ')).toBe('K7X92BQM');
    expect(normalizeRoomCode('K7X92B')).toBeNull();
    expect(normalizeRoomCode('K7X92BO0')).toBeNull();
  });

  it('retries with a new code when the first is taken', async () => {
    const network = new MemoryNetwork();
    await network.transport().host('AAAAAAAA');
    const codes = ['AAAAAAAA', 'BBBBBBBB'];
    const room = await openRoom(network.transport(), { generate: () => codes.shift()! });
    expect(room.code).toBe('BBBBBBBB');
  });

  it('gives up after repeated collisions', async () => {
    const network = new MemoryNetwork();
    await network.transport().host('AAAAAAAA');
    await expect(
      openRoom(network.transport(), { attempts: 3, generate: () => 'AAAAAAAA' }),
    ).rejects.toMatchObject({ code: 'id-taken' });
  });
});

describe('invitation URLs', () => {
  it('keeps the game path and replaces other query parameters', () => {
    const url = buildInvitationUrl('K7X92BQM', 'https://games.onepanfamily.com/who-is-who/?x=1#top');
    expect(url).toBe('https://games.onepanfamily.com/who-is-who/?room=K7X92BQM');
    expect(readInvitation(url)).toBe('K7X92BQM');
  });

  it('opens the game folder, not a language page, so each player keeps their language', () => {
    const url = buildInvitationUrl('K7X92BQM', 'https://games.onepanfamily.com/who-is-who/zh/');
    expect(url).toBe('https://games.onepanfamily.com/who-is-who/?room=K7X92BQM');
  });

  it('ignores malformed room parameters', () => {
    expect(readInvitation('https://games.onepanfamily.com/who-is-who/?room=<script>')).toBeNull();
    expect(readInvitation('https://games.onepanfamily.com/who-is-who/')).toBeNull();
  });
});

describe('reconnection backoff', () => {
  it('grows exponentially up to a cap', () => {
    const options = { baseMs: 100, maxMs: 1000 };
    expect([0, 1, 2, 3, 4, 9].map((n) => backoffDelay(n, options))).toEqual([
      100, 200, 400, 800, 1000, 1000,
    ]);
  });

  it('retries a bounded number of times, then surfaces the last error', async () => {
    const sleeps: number[] = [];
    const task = vi.fn().mockRejectedValue(new Error('down'));
    await expect(
      retryWithBackoff(task, {
        attempts: 4,
        baseMs: 10,
        maxMs: 25,
        sleep: async (ms) => void sleeps.push(ms),
      }),
    ).rejects.toThrow('down');
    expect(task).toHaveBeenCalledTimes(4);
    expect(sleeps).toEqual([10, 20, 25]);
  });

  it('stops early on success or a non-retryable error', async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue('ok');
    const noSleep = async () => {};
    expect(await retryWithBackoff(flaky, { attempts: 5, baseMs: 1, maxMs: 1, sleep: noSleep })).toBe('ok');
    expect(flaky).toHaveBeenCalledTimes(2);

    const fatal = vi.fn().mockRejectedValue(new TransportError('room-not-found'));
    await expect(
      retryWithBackoff(fatal, {
        attempts: 5,
        baseMs: 1,
        maxMs: 1,
        sleep: noSleep,
        shouldRetry: (e) => !(e instanceof TransportError),
      }),
    ).rejects.toBeInstanceOf(TransportError);
    expect(fatal).toHaveBeenCalledTimes(1);
  });
});

describe('protocol channel', () => {
  const schema = z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('HELLO'), name: z.string().max(10) }),
  ]);
  type Msg = z.infer<typeof schema>;

  async function pair() {
    const network = new MemoryNetwork();
    let hostConnection!: Connection;
    const endpoint = await network.transport().host('ROOM2345');
    endpoint.onConnection((c) => {
      hostConnection = c;
    });
    const guestConnection = await network.transport().join('ROOM2345');
    const received: Array<{ message: Msg; roundId: string | null }> = [];
    const rejected: RejectReason[] = [];
    new Channel<Msg, Msg>(hostConnection, {
      roomId: 'ROOM2345',
      incoming: schema,
      getRoundId: () => null,
      onMessage: (message, meta) => received.push({ message, roundId: meta.roundId }),
      onReject: (reason) => rejected.push(reason),
    });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const envelope = (over: Record<string, unknown> = {}) => ({
      v: PROTOCOL_VERSION,
      roomId: 'ROOM2345',
      roundId: null,
      id: crypto.randomUUID(),
      seq: 1,
      type: 'HELLO',
      payload: { name: 'Gus' },
      ...over,
    });
    return { guestConnection, received, rejected, settle, envelope };
  }

  it('delivers valid messages with their round stamp', async () => {
    const { guestConnection, received, settle } = await pair();
    const guest = new Channel<Msg, Msg>(guestConnection, {
      roomId: 'ROOM2345',
      incoming: schema,
      getRoundId: () => 'round-7',
      onMessage: () => {},
    });
    guest.send({ type: 'HELLO', name: 'Gus' });
    await settle();
    expect(received).toEqual([{ message: { type: 'HELLO', name: 'Gus' }, roundId: 'round-7' }]);
  });

  it('rejects duplicate, out-of-order, invalid, oversized and foreign messages', async () => {
    const { guestConnection, received, rejected, settle, envelope } = await pair();
    const first = envelope({ seq: 5 });
    guestConnection.send(first);
    guestConnection.send(first); // same message ID
    guestConnection.send(envelope({ seq: 4 })); // older sequence number
    guestConnection.send(envelope({ seq: 6, payload: { name: 'far-too-long-a-name' } }));
    guestConnection.send(envelope({ seq: 7, type: 'NOPE' }));
    guestConnection.send(envelope({ seq: 8, roomId: 'OTHER234' }));
    guestConnection.send(envelope({ seq: 9, v: 99 }));
    guestConnection.send(envelope({ seq: 10, payload: { name: 'x'.repeat(MAX_MESSAGE_CHARS) } }));
    guestConnection.send('not an envelope');
    await settle();
    expect(received).toHaveLength(1);
    expect(rejected).toEqual([
      'duplicate',
      'out-of-order',
      'invalid-payload',
      'invalid-payload',
      'wrong-room',
      'version',
      'oversized',
      'malformed',
    ]);
  });

  it('answers pings and closes a silent connection', async () => {
    vi.useFakeTimers();
    try {
      const network = new MemoryNetwork();
      const endpoint = await network.transport().host('ROOM2345');
      endpoint.onConnection(() => {}); // the other side never responds
      const connection = await network.transport().join('ROOM2345');
      const onClose = vi.fn();
      const channel = new Channel<Msg, Msg>(connection, {
        roomId: 'ROOM2345',
        incoming: schema,
        getRoundId: () => null,
        onMessage: () => {},
        onClose,
      });
      channel.startHeartbeat({ intervalMs: 100, timeoutMs: 350 });
      await vi.advanceTimersByTimeAsync(300);
      expect(onClose).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(300);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(channel.isOpen()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
