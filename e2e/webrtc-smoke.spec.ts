import { expect, test } from '@playwright/test';

/**
 * Real WebRTC smoke test: two independent browser contexts connected through PeerJS
 * and the public signaling service. It depends on the network, so it is excluded from
 * the default run. Use: npm run test:e2e:webrtc
 */
test('@webrtc two browsers connect over a real data channel', async ({ browser }) => {
  test.setTimeout(90_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  await host.goto('');
  await host.getByRole('button', { name: 'Create game' }).click();
  await host.getByLabel('Your name').fill('Hana');
  await host.getByRole('button', { name: 'Create room' }).click();
  await expect(host.getByTestId('room-code')).toBeVisible({ timeout: 30_000 });
  const inviteUrl = await host.getByTestId('invite-url').inputValue();

  await guest.goto(inviteUrl);
  await guest.getByLabel('Your name').fill('Gus');
  await guest.getByRole('button', { name: 'Ask to join' }).click();

  await host.getByRole('button', { name: 'Let them in' }).click({ timeout: 45_000 });
  await expect(guest.getByText("You're in!")).toBeVisible();
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(guest.getByRole('heading', { name: 'Choose your secret character' })).toBeVisible();

  await hostContext.close();
  await guestContext.close();
});
