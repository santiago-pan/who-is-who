import { expect, test } from '@playwright/test';
import { chooseSecret, byTurn } from './helpers';

/**
 * Relay-only checks (run by playwright.relay.config.ts): the two players are separate
 * browsers that only meet through the relay, and a guest whose network drops gets back
 * into the game on its own.
 */
test.skip(process.env.E2E_TRANSPORT !== 'relay', 'needs the relay');

test('separate browsers play over the relay and survive a network drop', async ({ browser }) => {
  test.setTimeout(240_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const sockets: string[] = [];
  for (const page of [host, guest]) page.on('websocket', (ws) => sockets.push(ws.url()));

  await host.goto('');
  await host.getByRole('button', { name: 'Create game' }).click();
  await host.getByLabel('Your name').fill('Hana');
  await host.getByRole('button', { name: 'Create room' }).click();
  const inviteUrl = await host.getByTestId('invite-url').inputValue();
  await guest.goto(inviteUrl);
  await guest.getByLabel('Your name').fill('Gus');
  await guest.getByRole('button', { name: 'Ask to join' }).click();
  await host.getByRole('button', { name: 'Let them in' }).click();
  await expect(guest.getByText("You're in!")).toBeVisible();
  await host.getByRole('button', { name: 'Start game' }).click();
  await chooseSecret(host, 'Ada');
  await chooseSecret(guest, 'Bruno');
  await byTurn(host, guest);

  expect(sockets.some((url) => url.includes('/room/who-is-who/') && url.includes('role=host'))).toBe(true);
  expect(sockets.some((url) => url.includes('/room/who-is-who/') && url.includes('role=guest'))).toBe(true);

  // The guest's network drops: the host sees it, and the guest comes back by itself.
  await guestContext.setOffline(true);
  // The relay notices the silence within a minute or so and tells the host.
  const lost = host.getByText('Gus lost connection');
  await expect(lost).toBeVisible({ timeout: 100_000 });
  await guestContext.setOffline(false);
  await expect(lost).toBeHidden({ timeout: 60_000 });
  await expect(guest.getByTestId('turn')).toBeVisible();

  await hostContext.close();
  await guestContext.close();
});
