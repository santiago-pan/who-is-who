import { expect, test } from '@playwright/test';
import { ask, byTurn, chooseSecret, createRoom, guess, LOCAL, requestJoin, startGame } from './helpers';

const SECRETS = { host: 'Ada', guest: 'Bruno' };

test('two players play a full game and a rematch in the same room', async ({ context }) => {
  const { host, guest, code } = await startGame(context);

  await chooseSecret(host, SECRETS.host);
  await expect(host.getByText('Waiting for Gus to choose…')).toBeVisible();
  await chooseSecret(guest, SECRETS.guest);

  const [first, second] = await byTurn(host, guest);
  const firstIsHost = first === host;

  // Turn 1: a guided question, answered automatically by the opponent's browser.
  await ask(first, 'Does your character wear glasses?');
  // Ada wears glasses, Bruno does not.
  await expect(first.getByTestId('last-answer')).toContainText(firstIsHost ? 'No' : 'Yes');
  await expect(first.getByTestId('remaining')).toContainText(firstIsHost ? '16' : '8');
  await expect(second.getByText('You answered:')).toBeVisible();

  // Eliminate and restore by hand.
  const target = firstIsHost ? 'Bruno' : 'Ada';
  await first.getByRole('button', { name: `Flip down ${target}` }).click();
  await expect(first.getByRole('button', { name: `Bring back ${target}` })).toBeVisible();
  await first.getByRole('button', { name: `Bring back ${target}` }).click();
  await first.getByRole('button', { name: 'End turn' }).click();

  // Turn 2: the other player.
  await expect(second.getByTestId('turn')).toHaveAttribute('data-mine', 'true');
  await ask(second, 'Does your character have a beard?');
  await second.getByRole('button', { name: 'End turn' }).click();

  // Turn 3: a correct guess ends the round for both.
  await expect(first.getByTestId('turn')).toHaveAttribute('data-mine', 'true');
  await guess(first, firstIsHost ? SECRETS.guest : SECRETS.host);
  await expect(first.getByTestId('result')).toHaveAttribute('data-won', 'true');
  await expect(second.getByTestId('result')).toHaveAttribute('data-won', 'false');

  // Secrets are revealed and verified on both sides.
  await expect(host.getByTestId('their-secret')).toContainText(SECRETS.guest);
  await expect(guest.getByTestId('their-secret')).toContainText(SECRETS.host);
  await expect(host.getByText('Fair play check passed')).toBeVisible();
  await expect(guest.getByText('Fair play check passed')).toBeVisible();

  // Rematch without a new room.
  await guest.getByRole('button', { name: 'Play again' }).click();
  await expect(host.getByText('Gus wants to play again!')).toBeVisible();
  await host.getByRole('button', { name: 'Play again' }).click();
  await expect(host.getByRole('heading', { name: 'Choose your secret character' })).toBeVisible();
  await expect(guest.getByRole('heading', { name: 'Choose your secret character' })).toBeVisible();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
});

test('an incorrect guess loses the round', async ({ context }) => {
  const { host, guest } = await startGame(context);
  await chooseSecret(host, SECRETS.host);
  await chooseSecret(guest, SECRETS.guest);
  const [first, second] = await byTurn(host, guest);
  await guess(first, 'Chen');
  await expect(first.getByTestId('result')).toHaveAttribute('data-won', 'false');
  await expect(second.getByTestId('result')).toHaveAttribute('data-won', 'true');
});

test('an unknown room code is explained', async ({ page }) => {
  await page.goto(LOCAL);
  await page.getByRole('button', { name: 'Join game' }).click();
  await page.getByLabel('Your name').fill('Gus');
  await page.getByLabel('Room code').fill('ZZZZZZZZ');
  await page.getByRole('button', { name: 'Ask to join' }).click();
  await expect(page.getByTestId('status')).toContainText("couldn't find that room");
});

test('a third player is turned away', async ({ context }) => {
  const host = await context.newPage();
  const guest = await context.newPage();
  const third = await context.newPage();
  const { inviteUrl } = await createRoom(host);
  await requestJoin(guest, inviteUrl);
  await host.getByRole('button', { name: 'Let them in' }).click();
  await expect(host.getByTestId('guest-row')).toContainText('Gus');
  await requestJoin(third, inviteUrl, 'Eve');
  await expect(third.getByTestId('status')).toContainText('already has two players');
});

test('the host can decline a join request', async ({ context }) => {
  const host = await context.newPage();
  const guest = await context.newPage();
  const { inviteUrl } = await createRoom(host);
  await requestJoin(guest, inviteUrl);
  await host.getByRole('button', { name: 'Decline' }).click();
  await expect(guest.getByTestId('status')).toContainText('declined');
});

test('both players recover from a page refresh mid-game', async ({ context }) => {
  const { host, guest } = await startGame(context);
  await chooseSecret(host, SECRETS.host);
  await chooseSecret(guest, SECRETS.guest);
  await byTurn(host, guest);

  // Guest refreshes: resumes with its token, secret intact.
  await guest.reload();
  await expect(guest.getByTestId('turn')).toBeVisible();
  await expect(guest.getByTestId('my-secret')).toHaveText('Bruno');

  // Host refreshes: the room re-opens and the guest reconnects on its own.
  await host.reload();
  await expect(host.getByTestId('turn')).toBeVisible();
  await expect(host.getByText('lost connection')).toBeHidden({ timeout: 20_000 });
  await expect(guest.getByText('Reconnecting')).toBeHidden({ timeout: 20_000 });

  // The game still works end to end.
  const [first, second] = await byTurn(host, guest);
  await ask(first, 'Is your character wearing a hat?');
  await expect(second.getByText('You answered:')).toBeVisible();
});

test('the guest sees when the host leaves', async ({ context }) => {
  const { host, guest } = await startGame(context);
  host.on('dialog', (dialog) => void dialog.accept());
  await host.getByRole('button', { name: 'Leave game' }).click();
  await expect(guest.getByTestId('status')).toContainText('The host has left the game.');
});

test('language choice is local, translated and remembered', async ({ page }) => {
  await page.goto(LOCAL);
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('menuitemradio', { name: 'Español' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('¿Quién es quién?');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('¿Quién es quién?');
  // The menu is operable from the keyboard too.
  await page.locator('[aria-haspopup="menu"]').click();
  await expect(page.getByRole('menuitemradio', { name: 'Español' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitemradio', { name: '繁體中文' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('猜猜我是誰？');
});

test('everything is served from the /who-is-who/ subpath', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === new URL(page.url() || request.url()).origin && !url.pathname.startsWith('/who-is-who/')) {
      outside.push(url.pathname);
    }
  });
  await page.goto('?room=K7X92BQM');
  await expect(page.getByLabel('Room code')).toHaveValue('K7X92BQM');
  expect(new URL(page.url()).pathname).toBe('/who-is-who/');
  expect(outside).toEqual([]);
});

test('the board fits the viewport', async ({ context, isMobile }) => {
  const { host, guest } = await startGame(context);
  await chooseSecret(host, SECRETS.host);
  await chooseSecret(guest, SECRETS.guest);
  await byTurn(host, guest);
  const columns = await host
    .locator('ul:has([data-character])')
    .first()
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(isMobile ? 4 : 6);
  const overflow = await host.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
