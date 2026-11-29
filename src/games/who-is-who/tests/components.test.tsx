import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../App';
import { initI18n } from '../../../platform/localization/i18n';
import nl from '../../../platform/localization/locales/nl.json';
import { MemoryNetwork } from '../../../platform/networking/memory-transport';
import { useSettings } from '../../../platform/settings/settings-store';
import { CharacterGrid } from '../components/CharacterGrid';
import { GuessDialog } from '../components/dialogs';
import { configureGameForTests } from '../hooks/game-store';
import { ClientController } from '../networking/client-controller';
import { createSide, loaded } from './harness';

let network: MemoryNetwork;

beforeAll(() => {
  initI18n();
});

beforeEach(() => {
  network = new MemoryNetwork();
  configureGameForTests(async () => network.transport());
  useSettings.setState({ language: 'en', playerName: '', autoEliminate: true, muted: true });
  window.history.replaceState(null, '', '/who-is-who/');
});

describe('home and language', () => {
  it('shows the main actions and how to play', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Who Is Who?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create game' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'How to play' }));
    expect(screen.getByRole('heading', { name: 'How to play' })).toBeInTheDocument();
  });

  it('switches language and remembers the choice', async () => {
    const user = userEvent.setup();
    render(<App />);
    const menuButton = screen.getByRole('button', { name: 'Language: English' });
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(menuButton);
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(menuButton);
    await user.click(screen.getByRole('menuitemradio', { name: 'Nederlands' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(await screen.findByRole('button', { name: nl.home.create })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('opf.settings')!).value.language).toBe('nl');
    expect(document.documentElement.lang).toBe('nl');
  });
});

describe('join form', () => {
  it('validates the name and the room code', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Join game' }));
    await user.click(screen.getByRole('button', { name: 'Ask to join' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter your name.');

    await user.type(screen.getByLabelText('Your name'), 'Gus');
    await user.type(screen.getByLabelText(/Room code/), 'abc');
    await user.click(screen.getByRole('button', { name: 'Ask to join' }));
    expect(screen.getByRole('alert')).toHaveTextContent("doesn't look like a room code");
  });

  it('explains when the room does not exist', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Join game' }));
    await user.type(screen.getByLabelText('Your name'), 'Gus');
    await user.type(screen.getByLabelText(/Room code/), 'k7x9 2bqm');
    await user.click(screen.getByRole('button', { name: 'Ask to join' }));
    expect(await screen.findByText(/couldn't find that room/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to home' }));
    expect(screen.getByRole('button', { name: 'Create game' })).toBeInTheDocument();
  });

  it('prefills the code from an invitation link', () => {
    window.history.replaceState(null, '', '/who-is-who/?room=K7X92BQM');
    render(<App />);
    expect(screen.getByLabelText(/Room code/)).toHaveValue('K7X92BQM');
    expect(screen.getByText(/invited to room K7X92BQM/)).toBeInTheDocument();
  });
});

describe('character grid and guess dialog', () => {
  it('marks eliminated characters with more than color', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    const characters = loaded.collection.characters;
    render(<CharacterGrid characters={characters} eliminated={['ada']} onPick={onPick} />);
    expect(screen.getAllByRole('button')).toHaveLength(24);
    const ada = screen.getByRole('button', { name: 'Ada' });
    expect(ada).toHaveAttribute('aria-pressed', 'true');
    expect(ada.querySelector('svg path')).not.toBeNull(); // the cross
    expect(screen.getByRole('button', { name: 'Bruno' }).querySelector('svg')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bruno' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(ada);
    expect(onPick).toHaveBeenCalledWith(characters[0]);
  });

  it('needs an explicit confirmation before a final guess', async () => {
    const onGuess = vi.fn();
    const user = userEvent.setup();
    render(
      <GuessDialog
        open
        candidates={loaded.collection.characters.slice(0, 4)}
        opponentName="Gus"
        onGuess={onGuess}
        onClose={() => {}}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Bruno' }));
    expect(onGuess).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent("If you're wrong, you lose the round.");
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Chen' }));
    await user.click(screen.getByRole('button', { name: "Yes, that's my guess" }));
    expect(onGuess).toHaveBeenCalledWith('chen');
  });
});

describe('a full game from the host’s screen', () => {
  it('creates a room, admits a guest, plays and wins', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Create
    await user.click(screen.getByRole('button', { name: 'Create game' }));
    await user.click(screen.getByRole('button', { name: 'Create room' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter your name.');
    await user.type(screen.getByLabelText('Your name'), 'Hana');
    await user.click(screen.getByRole('button', { name: 'Create room' }));

    // Lobby
    const roomCode = (await screen.findByTestId('room-code')).textContent!;
    expect(roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(screen.getByRole('img', { name: /QR code/ })).toBeInTheDocument();
    expect((screen.getByTestId('invite-url') as HTMLInputElement).value).toContain(`?room=${roomCode}`);
    expect(screen.getByRole('button', { name: 'Start game' })).toBeDisabled();

    // A guest (driven directly, without UI) asks to join
    const guestSide = createSide('guest', () => guest);
    const guest = new ClientController({
      transport: network.transport(),
      roomCode,
      name: 'Gus',
      listener: guestSide.listener,
    });
    await guest.connect();
    await user.click(await screen.findByRole('button', { name: 'Let them in' }));
    expect(await screen.findByTestId('guest-row')).toHaveTextContent('Gus');
    await user.click(screen.getByRole('button', { name: 'Start game' }));

    // Character selection
    expect(await screen.findByRole('heading', { name: 'Choose your secret character' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tap a character' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Ada' }));
    await user.click(screen.getByRole('button', { name: 'Choose Ada' }));
    expect(await screen.findByText('Waiting for Gus to choose…')).toBeInTheDocument();
    await guestSide.player!.chooseSecret(guestSide.state!.round!.id, 'bruno');

    // The starting player is random: if the guest goes first, let them take a turn.
    const turn = await screen.findByTestId('turn');
    if (turn.dataset.mine === 'false') {
      guest.dispatch({ type: 'ASK_QUESTION', questionId: 'hat:yes' });
      expect(await screen.findByText('You answered:')).toBeInTheDocument();
      guest.dispatch({ type: 'END_TURN' });
    }
    await waitFor(() => expect(screen.getByTestId('turn').dataset.mine).toBe('true'));

    // Ask a guided question; the guest's side answers from its own secret
    await user.click(screen.getByRole('button', { name: 'Ask a question' }));
    await user.click(screen.getByRole('button', { name: 'Does your character have a beard?' }));
    const answer = await screen.findByTestId('last-answer');
    expect(answer).toHaveTextContent('Yes');
    expect(screen.getByTestId('remaining')).toHaveTextContent('4 characters left');

    // Restore and eliminate by hand
    await user.click(screen.getByRole('button', { name: 'Bring back Ada' }));
    expect(screen.getByTestId('remaining')).toHaveTextContent('5 characters left');
    await user.click(screen.getByRole('button', { name: 'Flip down Ada' }));
    expect(screen.getByTestId('remaining')).toHaveTextContent('4 characters left');

    await user.click(screen.getByRole('button', { name: 'End turn' }));
    await waitFor(() => expect(screen.getByTestId('turn').dataset.mine).toBe('false'));
    expect(screen.getByRole('button', { name: 'Ask a question' })).toBeDisabled();
    guest.dispatch({ type: 'ASK_QUESTION', questionId: 'glasses:yes' });
    await screen.findByText('You answered:');
    guest.dispatch({ type: 'END_TURN' });
    await waitFor(() => expect(screen.getByTestId('turn').dataset.mine).toBe('true'));

    // The asked question is now marked in the picker
    await user.click(screen.getByRole('button', { name: 'Ask a question' }));
    expect(screen.getByRole('button', { name: /Does your character have a beard\?/ })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Guess, with confirmation
    await user.click(screen.getByRole('button', { name: 'Make a guess' }));
    const dialog = screen.getByRole('dialog', { name: 'Who is it?' });
    expect(within(dialog).getAllByRole('button', { name: /^[A-Z][a-z]+$/ })).toHaveLength(5); // 4 + Close
    await user.click(within(dialog).getByRole('button', { name: 'Bruno' }));
    await user.click(screen.getByRole('button', { name: "Yes, that's my guess" }));

    // Result, reveal and fair-play verification
    expect(await screen.findByTestId('result')).toHaveTextContent('You win!');
    expect(await screen.findByText('Fair play check passed')).toBeInTheDocument();
    expect(within(screen.getByTestId('their-secret')).getByText('Bruno')).toBeInTheDocument();
    expect(guestSide.state?.round?.result).toEqual({ winner: 'host', reason: 'correct_guess' });

    // Rematch in the same room
    await user.click(screen.getByRole('button', { name: 'Play again' }));
    expect(await screen.findByRole('button', { name: 'Waiting for Gus…' })).toBeDisabled();
    guest.dispatch({ type: 'REQUEST_REMATCH' });
    expect(await screen.findByRole('heading', { name: 'Choose your secret character' })).toBeInTheDocument();
  });
});
