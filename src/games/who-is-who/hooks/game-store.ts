import { create } from 'zustand';
import { clearInvitation, readInvitation } from '../../../platform/invitations/invitation-url';
import { createTransport } from '../../../platform/networking';
import { retryWithBackoff } from '../../../platform/networking/reconnection';
import { TransportError, type Transport } from '../../../platform/networking/transport';
import { useSettings } from '../../../platform/settings/settings-store';
import { playSound } from '../../../platform/settings/sound';
import { loadJson, removeJson, saveJson } from '../../../platform/settings/storage';
import { getCollection } from '../characters';
import { verifyPlayer, type Verification } from '../engine/rules';
import { opponentOf } from '../engine/state-machine';
import type { PublicState, Seat } from '../engine/types';
import { ClientController } from '../networking/client-controller';
import { HostController, type HostSnapshot } from '../networking/host-controller';
import { EMPTY_PRIVATE, LocalPlayer, type PrivateState } from '../networking/local-player';
import { GAME_ID, type ConnectionStatus, type SessionListener } from '../networking/messages';

export type Screen = 'home' | 'create' | 'join' | 'room';

const SESSION_KEY = 'opf.who-is-who.session';
/** Saved sessions older than this are discarded instead of resumed. */
export const SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

/** Minimum needed to recover from a page refresh. sessionStorage only: gone when the tab closes. */
interface SavedSession {
  seat: Seat;
  roomCode: string;
  name: string;
  resumeToken: string | null;
  privateState: PrivateState;
  host: HostSnapshot | null;
}

export interface GameStore {
  screen: Screen;
  busy: boolean;
  /** Translation key of the last error to show, if any. */
  error: string | null;
  seat: Seat | null;
  roomCode: string | null;
  invitedRoom: string | null;
  publicState: PublicState | null;
  privateState: PrivateState;
  status: ConnectionStatus | null;
  joinRequest: string | null;
  /** Result of checking the opponent's reveal for the finished round. */
  verification: (Verification & { roundId: string }) | null;

  init(): void;
  go(screen: Screen): void;
  createRoom(name: string, collectionId: string): Promise<void>;
  joinRoom(roomCode: string, name: string): Promise<void>;
  retry(): void;
  approveJoin(): void;
  declineJoin(): void;
  startGame(): void;
  chooseSecret(characterId: string): Promise<void>;
  ask(questionId: string): void;
  endTurn(): void;
  guess(characterId: string): void;
  toggleEliminated(characterId: string): void;
  rematch(): void;
  leave(): void;
}

// Live objects stay outside the store: they are not serializable view state.
let session: HostController | ClientController | null = null;
let player: LocalPlayer | null = null;
let saved: SavedSession | null = null;
let transportFactory: () => Promise<Transport> = () => createTransport(GAME_ID);
let initialized = false;

/** Test seam: swap the transport and reset module state. */
export function configureGameForTests(factory: () => Promise<Transport>): void {
  transportFactory = factory;
  session = null;
  player = null;
  saved = null;
  initialized = false;
  useGame.setState(INITIAL);
}

type ViewState = Pick<
  GameStore,
  | 'screen'
  | 'busy'
  | 'error'
  | 'seat'
  | 'roomCode'
  | 'invitedRoom'
  | 'publicState'
  | 'privateState'
  | 'status'
  | 'joinRequest'
  | 'verification'
>;

const INITIAL: ViewState = {
  screen: 'home',
  busy: false,
  error: null,
  seat: null,
  roomCode: null,
  invitedRoom: null,
  publicState: null,
  privateState: EMPTY_PRIVATE,
  status: null,
  joinRequest: null,
  verification: null,
};

const TERMINAL: ConnectionStatus[] = [
  'room-not-found',
  'rejected-full',
  'rejected-declined',
  'session-expired',
  'host-left',
];

function persist(patch: Partial<SavedSession> = {}): void {
  if (!saved) return;
  saved = { ...saved, ...patch };
  saveJson(sessionStorage, SESSION_KEY, saved);
}

function forget(): void {
  saved = null;
  removeJson(sessionStorage, SESSION_KEY);
}

function playTransitionSounds(seat: Seat, prev: PublicState | null, next: PublicState): void {
  if (!prev) return;
  if (!prev.players.guest && next.players.guest) playSound('join');
  const before = prev.round;
  const after = next.round;
  if (!after) return;
  if (next.phase === 'ROUND_FINISHED' && prev.phase !== 'ROUND_FINISHED') {
    playSound(after.result?.winner === seat ? 'win' : 'lose');
    return;
  }
  const last = after.history.at(-1);
  if (last?.kind === 'question' && after.history.length > (before?.history.length ?? 0)) {
    playSound(last.answer ? 'yes' : 'no');
    return;
  }
  const myTurnNow = next.phase === 'PLAYING' && after.turn === seat;
  const myTurnBefore = prev.phase === 'PLAYING' && before?.turn === seat && before.id === after.id;
  if (myTurnNow && !myTurnBefore) playSound('turn');
}

export const useGame = create<GameStore>((set, get) => {
  function handleState(seat: Seat, state: PublicState): void {
    const loaded = getCollection(state.settings.collectionId);
    player ??= new LocalPlayer({
      seat,
      loaded,
      send: (command) => session?.dispatch(command),
      onChange: (privateState) => {
        set({ privateState });
        persist({ privateState });
      },
      autoEliminate: () => useSettings.getState().autoEliminate,
      initial: saved?.privateState,
    });
    const prev = get().publicState;
    set({ publicState: state, privateState: player.private });
    playTransitionSounds(seat, prev, state);

    // Performing a duty as the host updates the state synchronously and re-enters this
    // function; when that happened, the newer call has already done the rest.
    player.onState(state);
    if (get().publicState !== state) return;

    const round = state.round;
    const verified = get().verification;
    if (state.phase !== 'ROUND_FINISHED' || !round) {
      if (verified) set({ verification: null });
    } else if (verified?.roundId !== round.id) {
      void verifyPlayer(round, opponentOf(seat), loaded).then((result) => {
        if (result && get().publicState?.round?.id === round.id) {
          set({ verification: { ...result, roundId: round.id } });
        }
      });
    }
  }

  function listenerFor(seat: Seat): SessionListener {
    return {
      onState: (state) => handleState(seat, state),
      onStatus: (status) => {
        if (status === 'connected') player?.resetDuties();
        set({ status });
        if (TERMINAL.includes(status)) forget();
      },
      onJoinRequest: (name) => {
        if (name) playSound('join');
        set({ joinRequest: name });
      },
    };
  }

  function reset(patch: Partial<ViewState> = {}): void {
    session = null;
    player = null;
    forget();
    set({ ...INITIAL, ...patch });
  }

  /** Runs duties that could not be sent while the session object was still being built. */
  function settle(): void {
    const state = get().publicState;
    if (!state || !player) return;
    player.resetDuties();
    player.onState(state);
  }

  async function startHost(start: (transport: Transport) => Promise<HostController>): Promise<void> {
    set({ busy: true, error: null, seat: 'host', screen: 'room', status: 'connecting' });
    try {
      const transport = await transportFactory();
      const controller = await start(transport);
      session = controller;
      set({ busy: false, roomCode: controller.roomCode });
      persist({ roomCode: controller.roomCode });
      settle();
    } catch (error) {
      console.error(error);
      reset({ screen: 'create', error: 'error.createFailed' });
    }
  }

  async function startGuest(roomCode: string, name: string, resumeToken: string | null) {
    set({ busy: true, error: null, seat: 'guest', roomCode, screen: 'room', status: 'connecting' });
    try {
      const controller = new ClientController({
        transport: await transportFactory(),
        roomCode,
        name,
        resumeToken,
        listener: listenerFor('guest'),
        onResumeToken: (token) => persist({ resumeToken: token }),
      });
      session = controller;
      set({ busy: false });
      await controller.connect();
    } catch (error) {
      console.error(error);
      set({ busy: false, status: 'failed' });
    }
  }

  const hostOptions = () => ({
    listener: listenerFor('host'),
    onSnapshot: (host: HostSnapshot) => persist({ host }),
  });

  return {
    ...INITIAL,

    init() {
      if (initialized) return;
      initialized = true;
      const invitedRoom = readInvitation(window.location.href);
      set({ invitedRoom });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && session instanceof ClientController) {
          session.checkConnection();
        }
      });
      // Back online after a network drop: try again straight away.
      window.addEventListener('online', () => {
        if (session instanceof ClientController) session.checkConnection();
      });

      const stored = loadJson<SavedSession>(sessionStorage, SESSION_KEY, SESSION_MAX_AGE_MS);
      if (!stored || (invitedRoom && invitedRoom !== stored.roomCode)) {
        removeJson(sessionStorage, SESSION_KEY);
        if (invitedRoom) set({ screen: 'join' });
        return;
      }

      // A refresh mid-game: pick the session back up.
      saved = stored;
      set({ privateState: stored.privateState });
      const snapshot = stored.host;
      if (stored.seat === 'host' && snapshot) {
        void startHost((transport) =>
          // The signaling service may still hold our old ID for a moment after a refresh.
          retryWithBackoff(
            () => HostController.restore({ transport, snapshot, ...hostOptions() }),
            {
              attempts: 6,
              baseMs: 700,
              maxMs: 5000,
              shouldRetry: (e) => e instanceof TransportError && e.code === 'id-taken',
            },
          ),
        );
      } else if (stored.seat === 'guest') {
        void startGuest(stored.roomCode, stored.name, stored.resumeToken);
      } else {
        forget();
      }
    },

    go(screen) {
      set({ screen, error: null });
    },

    async createRoom(name, collectionId) {
      if (get().busy) return;
      useSettings.getState().set({ playerName: name });
      saved = {
        seat: 'host',
        roomCode: '',
        name,
        resumeToken: null,
        privateState: EMPTY_PRIVATE,
        host: null,
      };
      await startHost((transport) =>
        HostController.create({ transport, name, collectionId, ...hostOptions() }),
      );
    },

    async joinRoom(roomCode, name) {
      if (get().busy) return;
      useSettings.getState().set({ playerName: name });
      player = null;
      saved = {
        seat: 'guest',
        roomCode,
        name,
        resumeToken: null,
        privateState: EMPTY_PRIVATE,
        host: null,
      };
      persist();
      await startGuest(roomCode, name, null);
    },

    retry() {
      if (saved?.seat !== 'guest') return;
      void startGuest(saved.roomCode, saved.name, saved.resumeToken);
    },

    approveJoin() {
      if (session instanceof HostController) session.approveJoin();
    },
    declineJoin() {
      if (session instanceof HostController) session.declineJoin();
    },
    startGame() {
      if (session instanceof HostController) session.startGame();
    },

    async chooseSecret(characterId) {
      const roundId = get().publicState?.round?.id;
      if (!roundId || !player) return;
      try {
        await player.chooseSecret(roundId, characterId);
      } catch (error) {
        console.error(error);
        set({ error: 'error.insecureContext' });
      }
    },

    ask(questionId) {
      session?.dispatch({ type: 'ASK_QUESTION', questionId });
    },
    endTurn() {
      session?.dispatch({ type: 'END_TURN' });
    },
    guess(characterId) {
      session?.dispatch({ type: 'MAKE_GUESS', characterId });
    },
    toggleEliminated(characterId) {
      if (!player) return;
      playSound(player.private.eliminated.includes(characterId) ? 'restore' : 'eliminate');
      player.toggleEliminated(characterId);
    },
    rematch() {
      session?.dispatch({ type: 'REQUEST_REMATCH' });
    },

    leave() {
      session?.leave();
      clearInvitation();
      reset();
    },
  };
});
