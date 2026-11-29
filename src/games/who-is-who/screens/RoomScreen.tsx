import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../platform/components/Button';
import ui from '../../../platform/components/ui.module.css';
import { useSettings } from '../../../platform/settings/settings-store';
import { getCollection, type LoadedCollection } from '../characters';
import { CharacterCard, CharacterGrid } from '../components/CharacterGrid';
import { AnswerChip, GuessDialog, questionKey, QuestionPicker } from '../components/dialogs';
import { InvitePanel } from '../components/InvitePanel';
import { Portrait } from '../components/Portrait';
import { opponentOf } from '../engine/state-machine';
import type { PublicState, Round, Seat } from '../engine/types';
import { useGame } from '../hooks/game-store';
import type { ConnectionStatus } from '../networking/messages';
import styles from '../styles/game.module.css';

const STATUS_KEYS: Partial<Record<ConnectionStatus, string>> = {
  connecting: 'status.connecting',
  'awaiting-approval': 'status.awaitingApproval',
  reconnecting: 'status.reconnecting',
  'room-not-found': 'status.roomNotFound',
  'rejected-full': 'status.rejectedFull',
  'rejected-declined': 'status.rejectedDeclined',
  'session-expired': 'status.sessionExpired',
  'host-left': 'status.hostLeft',
  failed: 'status.failed',
};
const WAITING: ConnectionStatus[] = ['connecting', 'awaiting-approval', 'reconnecting'];

interface RoomProps {
  state: PublicState;
  seat: Seat;
  loaded: LoadedCollection;
  myName: string;
  theirName: string;
}

/** Everything that happens inside a room, chosen by connection status and game phase. */
export function RoomScreen() {
  const { t } = useTranslation();
  const { publicState: state, seat, status, leave, retry } = useGame();

  // Before the first state arrives, or after the connection ended for good.
  const blocking = !state || (status && status !== 'connected' && status !== 'signaling-lost' && status !== 'reconnecting');
  if (!seat || blocking) {
    const waiting = !status || WAITING.includes(status);
    return (
      <main className={`${styles.page} ${styles.center}`} aria-live="polite">
        {waiting && <div className={styles.spinner} aria-hidden="true" />}
        <p className={styles.screenTitle} style={{ fontSize: '1.3rem' }} data-testid="status">
          {t((status && STATUS_KEYS[status]) ?? 'status.connecting')}
        </p>
        <div className={styles.row}>
          {status === 'failed' && (
            <Button variant="primary" onClick={retry}>
              {t('common.retry')}
            </Button>
          )}
          <Button onClick={leave}>{waiting ? t('common.cancel') : t('common.home')}</Button>
        </div>
      </main>
    );
  }

  const other = state.players[opponentOf(seat)];
  const props: RoomProps = {
    state,
    seat,
    loaded: getCollection(state.settings.collectionId),
    myName: state.players[seat]?.name ?? '',
    theirName: other?.name ?? '',
  };

  let banner: string | null = null;
  if (status === 'reconnecting') banner = t('status.reconnecting');
  else if (other && !other.connected) banner = t('status.opponentDisconnected', { name: other.name });
  else if (status === 'signaling-lost') banner = t('status.signalingLost');

  return (
    <main className={`${styles.page} ${styles.pageWide}`}>
      {banner && (
        <p className={styles.banner} role="status">
          {banner}
        </p>
      )}
      {state.phase !== 'LOBBY' && <VsBar {...props} />}
      {state.phase === 'LOBBY' && <Lobby {...props} />}
      {state.phase === 'CHARACTER_SELECTION' && (
        <>
          <Selection {...props} />
          <LeaveButton />
        </>
      )}
      {state.phase === 'PLAYING' && <Play {...props} />}
      {state.phase === 'ROUND_FINISHED' && <Finished {...props} />}
    </main>
  );
}

const CONFETTI_COLORS = ['#ffc531', '#ff6b4a', '#19c2a8', '#6a4cf5', '#ffffff', '#ff8fd0'];

function Confetti() {
  return (
    <div className={styles.confetti} aria-hidden="true">
      {Array.from({ length: 22 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animationDelay: `${(i % 7) * 110}ms`,
          }}
        />
      ))}
    </div>
  );
}

/** Both players side by side, with whose turn it is. Stays in view through the round. */
function VsBar({ state, seat, loaded, myName, theirName }: RoomProps) {
  const { t } = useTranslation();
  const privateState = useGame((s) => s.privateState);
  const round = state.round;
  const other = opponentOf(seat);
  const opponent = state.players[other];
  const mySecret = privateState.secretId ? loaded.byId.get(privateState.secretId) : null;
  const reveal = state.phase === 'ROUND_FINISHED' ? round?.reveals[other] : undefined;
  const theirSecret = reveal ? loaded.byId.get(reveal.characterId) : null;
  const playing = state.phase === 'PLAYING';
  const myTurn = playing && round?.turn === seat;
  const theirTurn = playing && round?.turn === other;

  return (
    <div className={styles.vs}>
      <div className={`${styles.vsPlayer} ${myTurn ? styles.vsActive : ''}`}>
        <div className={`${styles.vsAvatar} ${mySecret ? '' : styles.mystery}`}>
          {mySecret ? <Portrait character={mySecret} /> : <span aria-hidden="true">?</span>}
        </div>
        <div className={styles.vsText}>
          <span className={styles.vsName}>{myName}</span>
          <span className={styles.vsSub}>
            <span className="visually-hidden">{t('play.secret')}: </span>
            <span data-testid="my-secret">{mySecret ? mySecret.name : '…'}</span>
          </span>
        </div>
      </div>
      <div className={styles.vsMid}>
        <span className={styles.vsMark} aria-hidden="true">
          VS
        </span>
        {round && <span className={styles.vsRound}>{t('play.round', { n: round.number })}</span>}
      </div>
      <div className={`${styles.vsPlayer} ${styles.vsThem} ${theirTurn ? styles.vsActive : ''}`}>
        <div className={`${styles.vsAvatar} ${theirSecret ? '' : styles.mystery}`}>
          {theirSecret ? <Portrait character={theirSecret} /> : <span aria-hidden="true">?</span>}
        </div>
        <div className={styles.vsText}>
          <span className={styles.vsName}>
            <PlayerDot connected={Boolean(opponent?.connected)} />
            {theirName}
          </span>
          <span className={styles.vsSub}>{theirSecret ? theirSecret.name : '???'}</span>
        </div>
      </div>
    </div>
  );
}

function PlayerDot({ connected }: { connected: boolean }) {
  const { t } = useTranslation();
  return (
    <span
      className={`${styles.dot} ${connected ? '' : styles.dotOff}`}
      role="img"
      aria-label={connected ? t('status.online') : t('status.offline')}
    />
  );
}

function Lobby({ state, seat, theirName }: RoomProps) {
  const { t } = useTranslation();
  const { joinRequest, approveJoin, declineJoin, startGame, roomCode } = useGame();
  const { host, guest } = state.players;
  const isHost = seat === 'host';

  return (
    <>
      <h1 className={styles.screenTitle}>{t('lobby.title')}</h1>
      {isHost && joinRequest && (
        <section className={`${ui.card} ${styles.stack} ${styles.request}`} role="alert">
          <h2>{t('lobby.joinRequest', { name: joinRequest })}</h2>
          <div className={styles.row}>
            <Button variant="primary" onClick={approveJoin}>
              {t('lobby.approve')}
            </Button>
            <Button onClick={declineJoin}>{t('lobby.decline')}</Button>
          </div>
        </section>
      )}
      <div className={styles.lobbyGrid}>
        {isHost && roomCode && <InvitePanel roomCode={roomCode} />}
        <div className={styles.stack}>
          <section className={`${styles.panel} ${styles.stack}`}>
            <h2>{t('lobby.players')}</h2>
            <ul className={styles.playerList}>
              <li className={styles.playerRow}>
                <span className={styles.seat} aria-hidden="true">
                  1
                </span>
                <PlayerDot connected={host.connected} />
                {host.name}
                <span className={styles.tag}>{t('lobby.host')}</span>
              </li>
              {guest ? (
                <li className={styles.playerRow} data-testid="guest-row">
                  <span className={`${styles.seat} ${styles.seatTwo}`} aria-hidden="true">
                    2
                  </span>
                  <PlayerDot connected={guest.connected} />
                  {guest.name}
                </li>
              ) : (
                <li className={`${styles.playerRow} ${styles.playerRowEmpty}`}>
                  {t('lobby.waitingPlayer')}
                </li>
              )}
            </ul>
            <p className={styles.muted}>
              {t('create.collection')}: {t(`collection.${state.settings.collectionId}`)}
            </p>
            {isHost ? (
              <>
                <Button
                  variant="primary"
                  size="large"
                  block
                  disabled={!guest?.connected}
                  onClick={startGame}
                >
                  {t('lobby.start')}
                </Button>
                {!guest && <p className={ui.hint}>{t('lobby.startHint')}</p>}
              </>
            ) : (
              <p className={styles.banner}>{t('lobby.waitingHost', { name: theirName })}</p>
            )}
          </section>
          <LeaveButton />
        </div>
      </div>
    </>
  );
}

function LeaveButton() {
  const { t } = useTranslation();
  const leave = useGame((s) => s.leave);
  return (
    <Button
      variant="ghost"
      onClick={() => {
        if (window.confirm(t('common.leaveConfirm'))) leave();
      }}
    >
      {t('common.leave')}
    </Button>
  );
}

function Selection({ state, seat, loaded, theirName }: RoomProps) {
  const { t } = useTranslation();
  const { privateState, chooseSecret, error } = useGame();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const secret = privateState.secretId ? loaded.byId.get(privateState.secretId) : null;
  const picked = pickedId ? loaded.byId.get(pickedId) : null;
  const committed = Boolean(state.round?.commitments[seat]);

  if (secret) {
    return (
      <div className={`${styles.stack} ${styles.center}`}>
        <h1 className={styles.screenTitle}>{t('select.chosen')}</h1>
        <div style={{ width: 180 }}>
          <CharacterCard character={secret} />
        </div>
        {committed && <div className={styles.spinner} aria-hidden="true" />}
        <p className={styles.muted} role="status">
          {t('select.waiting', { name: theirName })}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className={styles.stack}>
        <h1 className={styles.screenTitle}>{t('select.title')}</h1>
        <p className={styles.muted}>{t('select.hint', { name: theirName })}</p>
        {error && (
          <p className={ui.errorText} role="alert">
            {t(error)}
          </p>
        )}
      </div>
      <CharacterGrid
        characters={loaded.collection.characters}
        selectedId={pickedId}
        onPick={(character) => setPickedId(character.id)}
      />
      <div className={styles.actions}>
        <Button
          variant="primary"
          size="large"
          disabled={!picked}
          onClick={() => picked && void chooseSecret(picked.id)}
        >
          {picked ? t('select.confirm', { name: picked.name }) : t('select.pickFirst')}
        </Button>
      </div>
    </>
  );
}

function TurnPanel({ round, seat, theirName }: { round: Round; seat: Seat; theirName: string }) {
  const { t } = useTranslation();
  const autoEliminate = useSettings((s) => s.autoEliminate);
  const mine = round.turn === seat;
  const last = round.history.at(-1);
  const lastQuestion = last?.kind === 'question' ? last : null;

  let detail: React.ReactNode;
  if (mine) {
    if (round.turnPhase === 'AWAITING_QUESTION') detail = t('play.askPrompt');
    else if (round.turnPhase === 'ELIMINATING' && lastQuestion) {
      detail = (
        <>
          <span className={styles.asked} data-testid="last-answer">
            {t(questionKey(lastQuestion.questionId))} <AnswerChip answer={lastQuestion.answer} />
          </span>
          <span>{autoEliminate ? t('play.autoEliminated') : t('play.eliminatePrompt')}</span>
        </>
      );
    } else detail = t('play.waitingAnswer');
  } else if (round.turnPhase === 'ELIMINATING' && lastQuestion) {
    detail = (
      <>
        <span>{t('play.theyAsked', { name: theirName })}</span>
        <span className={styles.asked}>{t(questionKey(lastQuestion.questionId))}</span>
        <span className={styles.asked}>
          {t('play.youAnswered')} <AnswerChip answer={lastQuestion.answer} />
        </span>
      </>
    );
  } else if (round.turnPhase === 'AWAITING_GUESS_RESULT') {
    detail = t('play.theyGuessing', { name: theirName });
  } else detail = t('play.theyAreThinking', { name: theirName });

  return (
    // Keyed by turn so the entrance animation replays on every turn change.
    <section
      key={`${round.turn}-${round.history.length}`}
      className={`${styles.turn} ${mine ? styles.turnMine : ''}`}
      role="status"
      data-testid="turn"
      data-mine={mine}
    >
      <span className={styles.turnLabel}>
        {mine ? t('play.yourTurn') : t('play.theirTurn', { name: theirName })}
      </span>
      {detail}
    </section>
  );
}

function Play({ state, seat, loaded, theirName }: RoomProps) {
  const { t } = useTranslation();
  const { privateState, toggleEliminated, ask, endTurn, guess } = useGame();
  const autoEliminate = useSettings((s) => s.autoEliminate);
  const setSettings = useSettings((s) => s.set);
  const [asking, setAsking] = useState(false);
  const [guessing, setGuessing] = useState(false);
  const round = state.round;
  if (!round) return null;

  const characters = loaded.collection.characters;
  const { eliminated } = privateState;
  const remaining = characters.filter((c) => !eliminated.includes(c.id));
  const mine = round.turn === seat;
  const canAsk = mine && round.turnPhase === 'AWAITING_QUESTION';
  const canEnd = mine && round.turnPhase === 'ELIMINATING';

  return (
    <div className={styles.playLayout}>
      <div className={styles.stack}>
        <TurnPanel round={round} seat={seat} theirName={theirName} />
        <section className={styles.board} aria-labelledby="board-title">
          <div className={styles.boardHead}>
            <h2 id="board-title">{t('finished.theirSecret', { name: theirName })}</h2>
            <span className={styles.count} data-testid="remaining">
              {t('play.remaining', { count: remaining.length })}
            </span>
          </div>
          <CharacterGrid
            characters={characters}
            eliminated={eliminated}
            labelFor={(c, down) => t(down ? 'play.restore' : 'play.eliminate', { name: c.name })}
            onPick={(c) => toggleEliminated(c.id)}
          />
        </section>
        <div className={styles.actions}>
          {canEnd ? (
            <Button variant="primary" size="large" onClick={endTurn}>
              {t('play.endTurn')}
            </Button>
          ) : (
            <>
              <Button variant="primary" size="large" disabled={!canAsk} onClick={() => setAsking(true)}>
                {t('play.ask')}
              </Button>
              <Button variant="sun" size="large" disabled={!canAsk} onClick={() => setGuessing(true)}>
                {t('play.guess')}
              </Button>
            </>
          )}
        </div>
      </div>

      <aside className={styles.side}>
        <section className={`${styles.panel} ${styles.stack}`}>
          <h2>{t('play.history')}</h2>
          {round.history.length === 0 ? (
            <p className={styles.muted}>{t('play.historyEmpty')}</p>
          ) : (
            <ol className={styles.history}>
              {round.history.map((entry, index) => (
                <li
                  key={index}
                  className={`${styles.historyItem} ${entry.by === seat ? '' : styles.historyTheirs}`}
                >
                  <span className={styles.historyWho}>
                    {entry.by === seat ? t('common.you') : theirName}
                  </span>
                  <span className={styles.asked}>
                    {entry.kind === 'question'
                      ? t(questionKey(entry.questionId))
                      : t('play.historyGuess', {
                          character: loaded.byId.get(entry.characterId)?.name ?? '?',
                        })}
                    <AnswerChip answer={entry.kind === 'question' ? entry.answer : entry.correct} />
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={autoEliminate}
            onChange={(event) => setSettings({ autoEliminate: event.target.checked })}
          />
          {t('play.autoEliminate')}
        </label>
        <LeaveButton />
      </aside>

      <QuestionPicker
        open={asking && canAsk}
        loaded={loaded}
        history={round.history}
        seat={seat}
        onClose={() => setAsking(false)}
        onPick={(questionId) => {
          setAsking(false);
          ask(questionId);
        }}
      />
      <GuessDialog
        open={guessing && canAsk}
        candidates={remaining.length ? remaining : characters}
        opponentName={theirName}
        onClose={() => setGuessing(false)}
        onGuess={guess}
      />
    </div>
  );
}

function Finished({ state, seat, loaded, theirName }: RoomProps) {
  const { t } = useTranslation();
  const { privateState, verification, rematch } = useGame();
  const round = state.round;
  if (!round?.result) return null;

  const other = opponentOf(seat);
  const won = round.result.winner === seat;
  const finalGuess = round.history.findLast((entry) => entry.kind === 'guess');
  const guessedName =
    finalGuess?.kind === 'guess' ? (loaded.byId.get(finalGuess.characterId)?.name ?? '?') : '?';
  const iGuessed = finalGuess?.by === seat;
  const correct = round.result.reason === 'correct_guess';
  const reasonKey = `finished.${correct ? 'correctGuess' : 'wrongGuess'}${iGuessed ? 'You' : 'They'}`;

  const mySecret = privateState.secretId ? loaded.byId.get(privateState.secretId) : null;
  const theirReveal = round.reveals[other];
  const theirSecret = theirReveal ? loaded.byId.get(theirReveal.characterId) : null;
  const fair = verification && verification.roundId === round.id ? verification.commitment && verification.answers : null;

  return (
    <div className={styles.stack}>
      <div className={styles.result}>
        {won && <Confetti />}
        <span className={styles.resultEmoji} aria-hidden="true">
          {won ? '🎉' : '🤝'}
        </span>
        <h1
          className={`${styles.resultTitle} ${won ? styles.resultWon : ''}`}
          data-testid="result"
          data-won={won}
        >
          {won ? t('finished.youWin') : t('finished.youLose', { name: theirName })}
        </h1>
        <p>{t(reasonKey, { name: theirName, character: guessedName })}</p>
      </div>

      <div className={styles.reveals}>
        <div className={styles.reveal}>
          {mySecret && <CharacterCard character={mySecret} />}
          <span>{t('finished.yourSecret')}</span>
        </div>
        <div className={styles.reveal} data-testid="their-secret">
          {theirSecret ? <CharacterCard character={theirSecret} /> : <div className={styles.spinner} />}
          <span>{t('finished.theirSecret', { name: theirName })}</span>
        </div>
      </div>

      <div className={styles.center} style={{ display: 'grid' }}>
        {fair === true && (
          <span className={styles.fair}>
            <span aria-hidden="true">✓</span> {t('finished.verified')}
          </span>
        )}
        {fair === false && (
          <p className={`${styles.fair} ${styles.unfair}`} role="alert">
            {t('finished.notVerified', { name: theirName })}
          </p>
        )}
      </div>

      {round.rematch[other] && !round.rematch[seat] && (
        <p className={styles.banner} role="status">
          {t('finished.rematchOffered', { name: theirName })}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="primary" size="large" disabled={round.rematch[seat]} onClick={rematch}>
          {round.rematch[seat] ? t('finished.rematchWaiting', { name: theirName }) : t('finished.rematch')}
        </Button>
      </div>
      <LeaveButton />
    </div>
  );
}
