import { describe, expect, it, vi } from 'vitest';
import { MemoryNetwork } from '../../../platform/networking/memory-transport';
import { ClientController } from '../networking/client-controller';
import { HostController } from '../networking/host-controller';
import { createSide, createTable, flush, testRandom } from './harness';

type Table = Awaited<ReturnType<typeof createTable>>;

async function startRound(table: Table, hostSecret = 'ada', guestSecret = 'bruno') {
  const roundId = table.hostSide.state!.round!.id;
  await table.hostSide.player!.chooseSecret(roundId, hostSecret);
  await table.guestSide.player!.chooseSecret(roundId, guestSecret);
  await vi.waitFor(() => expect(table.guestSide.state?.phase).toBe('PLAYING'));
}

describe('host and guest sessions', () => {
  it('requires host approval before a guest is seated', async () => {
    const table = await createTable();
    await table.guest.connect();
    await flush();
    expect(table.hostSide.joinRequest).toBe('Gus');
    expect(table.guestSide.statuses.at(-1)).toBe('awaiting-approval');
    expect(table.hostSide.state?.players.guest).toBeNull();

    table.host.approveJoin();
    await flush();
    expect(table.guestSide.statuses.at(-1)).toBe('connected');
    expect(table.guestSide.state?.players.guest).toEqual({ name: 'Gus', connected: true });
    expect(table.resumeToken).toMatch(/^[0-9a-f]{32}$/);
  });

  it('tells a declined guest, and reports unknown rooms', async () => {
    const table = await createTable();
    await table.guest.connect();
    await flush();
    table.host.declineJoin();
    await flush();
    expect(table.guestSide.statuses.at(-1)).toBe('rejected-declined');

    const side = createSide('guest', () => null);
    const lost = new ClientController({
      transport: table.network.transport(),
      roomCode: 'NOSUCHRM',
      name: 'Gus',
      listener: side.listener,
    });
    await lost.connect();
    expect(side.statuses.at(-1)).toBe('room-not-found');
  });

  it('rejects a third player gracefully', async () => {
    const table = await createTable();
    await table.seat();
    const side = createSide('guest', () => null);
    const third = new ClientController({
      transport: table.network.transport(),
      roomCode: table.host.roomCode,
      name: 'Eve',
      listener: side.listener,
    });
    await third.connect();
    await flush();
    expect(side.statuses.at(-1)).toBe('rejected-full');
    expect(table.hostSide.joinRequest).toBeNull();
    expect(table.hostSide.state?.players.guest?.name).toBe('Gus');
  });

  it('plays a full guided round, keeps secrets private, verifies and rematches', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    expect(table.guestSide.state?.phase).toBe('CHARACTER_SELECTION');

    await startRound(table, 'ada', 'bruno');
    const round1 = table.hostSide.state!.round!.id;

    // Host asks; the guest's browser answers from its own secret (Bruno has a beard).
    table.host.dispatch({ type: 'ASK_QUESTION', questionId: 'facialHair:beard' });
    await flush();
    expect(table.hostSide.state?.round?.history).toEqual([
      { kind: 'question', by: 'host', questionId: 'facialHair:beard', answer: true },
    ]);
    // Auto-elimination flipped down everyone without a beard on the host's own board.
    expect(table.hostSide.player!.private.eliminated).toHaveLength(20);
    expect(table.hostSide.player!.private.eliminated).not.toContain('bruno');

    table.host.dispatch({ type: 'END_TURN' });
    await flush();

    // Guest asks; the host's browser answers (Ada wears glasses).
    table.guest.dispatch({ type: 'ASK_QUESTION', questionId: 'glasses:yes' });
    await flush();
    expect(table.guestSide.state?.round?.history.at(-1)).toMatchObject({ by: 'guest', answer: true });
    table.guest.dispatch({ type: 'END_TURN' });
    await flush();

    // Until the round ends, no secret character or nonce has crossed the wire.
    const beforeGuess = table.wire.join('\n');
    expect(beforeGuess).not.toContain('"characterId"');
    expect(beforeGuess).not.toContain('"nonce"');
    expect(beforeGuess).not.toContain(table.hostSide.player!.private.nonce!);
    expect(beforeGuess).not.toContain(table.guestSide.player!.private.nonce!);

    table.host.dispatch({ type: 'MAKE_GUESS', characterId: 'bruno' });
    await flush();
    const finished = table.guestSide.state!;
    expect(finished.phase).toBe('ROUND_FINISHED');
    expect(finished.round?.result).toEqual({ winner: 'host', reason: 'correct_guess' });
    // Both browsers revealed, and both ends hold identical state.
    expect(finished.round?.reveals.host?.characterId).toBe('ada');
    expect(finished.round?.reveals.guest?.characterId).toBe('bruno');
    expect(table.hostSide.state).toEqual(finished);

    table.guest.dispatch({ type: 'REQUEST_REMATCH' });
    table.host.dispatch({ type: 'REQUEST_REMATCH' });
    await flush();
    expect(table.guestSide.state?.phase).toBe('CHARACTER_SELECTION');
    expect(table.guestSide.state?.round?.number).toBe(2);
    expect(table.guestSide.state?.round?.id).not.toBe(round1);
    expect(table.guestSide.state?.roomId).toBe(table.host.roomCode);
    expect(table.guestSide.player!.private.secretId).toBeNull();
  });

  it('a wrong guess loses the round', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    await startRound(table, 'ada', 'bruno');
    table.host.dispatch({ type: 'MAKE_GUESS', characterId: 'chen' });
    await flush();
    expect(table.hostSide.state?.round?.result).toEqual({ winner: 'guest', reason: 'wrong_guess' });
  });

  it('refuses out-of-turn commands from the guest and resynchronizes them', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    await startRound(table);
    const before = table.hostSide.state;
    table.guest.dispatch({ type: 'ASK_QUESTION', questionId: 'hat:yes' });
    await flush();
    expect(table.guestSide.errors).toContain('not_your_turn');
    expect(table.hostSide.state).toBe(before);
  });

  it('reconnects a dropped guest with its resume token and keeps the game going', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    await startRound(table);

    table.network.links.at(-1)!.host.close(); // the network drops
    await vi.waitFor(() => expect(table.guestSide.statuses).toContain('reconnecting'));
    await vi.waitFor(() => expect(table.guestSide.statuses.at(-1)).toBe('connected'));
    expect(table.hostSide.state?.players.guest?.connected).toBe(true);
    expect(table.hostSide.state?.phase).toBe('PLAYING');

    table.host.dispatch({ type: 'ASK_QUESTION', questionId: 'hat:yes' });
    await flush();
    expect(table.guestSide.state?.round?.history).toHaveLength(1);
  });

  it('rejects a resume attempt with the wrong token', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    const side = createSide('guest', () => null);
    const intruder = new ClientController({
      transport: table.network.transport(),
      roomCode: table.host.roomCode,
      name: 'Eve',
      resumeToken: 'f'.repeat(32),
      listener: side.listener,
    });
    await intruder.connect();
    await flush();
    expect(side.statuses.at(-1)).toBe('session-expired');
    expect(table.hostSide.state?.players.guest?.name).toBe('Gus');
  });

  it('restores the host after a page refresh from its snapshot', async () => {
    const table = await createTable();
    await table.seat();
    table.host.startGame();
    await flush();
    await startRound(table);
    const snapshot = table.snapshots.at(-1)!;

    // The host tab reloads: its endpoint and connections vanish.
    const network2 = new MemoryNetwork();
    const hostSide = createSide('host', () => restored);
    const restored: HostController = await HostController.restore({
      transport: network2.transport(),
      snapshot,
      listener: hostSide.listener,
      random: testRandom(),
    });
    expect(restored.roomCode).toBe(table.host.roomCode);
    expect(hostSide.state?.phase).toBe('PLAYING');
    expect(hostSide.state?.players.guest?.connected).toBe(false);
    expect(hostSide.state!.revision).toBeGreaterThan(snapshot.state.revision);

    const guestSide = createSide('guest', () => null);
    const guest = new ClientController({
      transport: network2.transport(),
      roomCode: restored.roomCode,
      name: 'Gus',
      resumeToken: snapshot.guestToken,
      listener: guestSide.listener,
    });
    await guest.connect();
    await flush();
    expect(guestSide.statuses.at(-1)).toBe('connected');
    expect(hostSide.state?.players.guest?.connected).toBe(true);
  });

  it('tells the guest when the host leaves, and frees the seat when the guest leaves', async () => {
    const table = await createTable();
    await table.seat();
    table.guest.leave();
    await flush();
    expect(table.hostSide.state?.players.guest).toBeNull();

    const guest2 = table.replaceGuest(null);
    await guest2.connect();
    await flush();
    table.host.approveJoin();
    await flush();
    table.host.leave();
    await flush();
    expect(table.guestSide.statuses.at(-1)).toBe('host-left');
  });
});
