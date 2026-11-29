import { MemoryNetwork } from '../../../platform/networking/memory-transport';
import type { Connection, Transport } from '../../../platform/networking/transport';
import { getCollection } from '../characters';
import type { PublicState, ReduceEnv, Seat } from '../engine/types';
import { ClientController } from '../networking/client-controller';
import { HostController, type HostRandom, type HostSnapshot } from '../networking/host-controller';
import { LocalPlayer } from '../networking/local-player';
import type { ConnectionStatus, SessionListener } from '../networking/messages';

export const loaded = getCollection('classic');

export function testEnv(firstTurn: Seat = 'host'): ReduceEnv {
  let round = 0;
  return {
    newRoundId: () => `round-${++round}`,
    pickFirstTurn: () => firstTurn,
    isQuestionId: (id) => loaded.questionById.has(id),
    isCharacterId: (id) => loaded.byId.has(id),
  };
}

export function testRandom(): HostRandom {
  let round = 0;
  let token = 0;
  return {
    roundId: () => `round-${++round}`,
    coinFlip: () => true, // host always starts
    token: () => (++token).toString(16).padStart(32, '0'),
  };
}

/** Wraps a transport so every payload put on the wire is recorded as JSON text. */
export function recording(transport: Transport, wire: string[]): Transport {
  const wrap = (connection: Connection): Connection => ({
    send: (data) => {
      wire.push(JSON.stringify(data));
      connection.send(data);
    },
    close: () => connection.close(),
    isOpen: () => connection.isOpen(),
    onData: (handler) => connection.onData(handler),
    onClose: (handler) => connection.onClose(handler),
  });
  return {
    host: async (code) => {
      const endpoint = await transport.host(code);
      return {
        ...endpoint,
        onConnection: (handler) => endpoint.onConnection((c) => handler(wrap(c))),
      };
    },
    join: async (code) => wrap(await transport.join(code)),
  };
}

export interface Side {
  state: PublicState | null;
  statuses: ConnectionStatus[];
  errors: string[];
  joinRequest: string | null;
  player: LocalPlayer | null;
  listener: SessionListener;
}

/** A player's view: mirrors what the UI store does, minus React. */
export function createSide(seat: Seat, send: () => { dispatch: LocalPlayer['onState'] | unknown } | null): Side {
  const side: Side = {
    state: null,
    statuses: [],
    errors: [],
    joinRequest: null,
    player: null,
    listener: {
      onState: (state) => {
        side.state = state;
        side.player ??= new LocalPlayer({
          seat,
          loaded,
          send: (command) => (send() as { dispatch(c: unknown): void } | null)?.dispatch(command),
          onChange: () => {},
          autoEliminate: () => true,
        });
        side.player.onState(state);
      },
      onStatus: (status) => {
        if (status === 'connected') side.player?.resetDuties();
        side.statuses.push(status);
      },
      onJoinRequest: (name) => {
        side.joinRequest = name;
      },
      onError: (code) => side.errors.push(code),
    },
  };
  return side;
}

export const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

export async function createTable() {
  const network = new MemoryNetwork();
  const wire: string[] = [];
  const snapshots: HostSnapshot[] = [];
  const hostSide = createSide('host', () => host);
  const guestSide = createSide('guest', () => guest);

  const host: HostController = await HostController.create({
    transport: recording(network.transport(), wire),
    name: 'Hana',
    collectionId: 'classic',
    listener: hostSide.listener,
    onSnapshot: (s) => snapshots.push(s),
    random: testRandom(),
  });

  let resumeToken: string | null = null;
  const newGuest = (name = 'Gus', token: string | null = null) =>
    new ClientController({
      transport: recording(network.transport(), wire),
      roomCode: host.roomCode,
      name,
      listener: guestSide.listener,
      resumeToken: token,
      onResumeToken: (t) => {
        resumeToken = t;
      },
      reconnect: { attempts: 3, baseMs: 1, maxMs: 2 },
    });
  let guest = newGuest();

  return {
    network,
    wire,
    snapshots,
    host,
    hostSide,
    guestSide,
    get guest() {
      return guest;
    },
    get resumeToken() {
      return resumeToken;
    },
    replaceGuest(token: string | null) {
      guestSide.player = null;
      guest = newGuest('Gus', token);
      return guest;
    },
    newGuest,
    /** Guest joins and the host lets them in. */
    async seat() {
      await guest.connect();
      await flush();
      host.approveJoin();
      await flush();
    },
  };
}
