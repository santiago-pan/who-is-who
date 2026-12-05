import { expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * Selects the dev-only BroadcastChannel transport (two tabs of one browser context).
 * Under playwright.relay.config.ts the same tests run over the real relay instead.
 */
export const LOCAL = process.env.E2E_TRANSPORT === 'relay' ? '' : '?transport=local';

export async function createRoom(page: Page, name = 'Hana'): Promise<{ code: string; inviteUrl: string }> {
  await page.goto(LOCAL);
  await page.getByRole('button', { name: 'Create game' }).click();
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Create room' }).click();
  const code = (await page.getByTestId('room-code').textContent()) ?? '';
  const inviteUrl = await page.getByTestId('invite-url').inputValue();
  return { code, inviteUrl };
}

export async function requestJoin(page: Page, inviteUrl: string, name = 'Gus'): Promise<void> {
  await page.goto(inviteUrl);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Ask to join' }).click();
}

/** Host creates, guest joins by invitation link, host approves and starts. */
export async function startGame(context: BrowserContext): Promise<{ host: Page; guest: Page; code: string }> {
  const host = await context.newPage();
  const guest = await context.newPage();
  const { code, inviteUrl } = await createRoom(host);
  await requestJoin(guest, inviteUrl);
  await host.getByRole('button', { name: 'Let them in' }).click();
  await expect(guest.getByText("You're in!")).toBeVisible();
  await host.getByRole('button', { name: 'Start game' }).click();
  return { host, guest, code };
}

export async function chooseSecret(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: `Choose ${name}` }).click();
}

/** Returns [active, waiting] once the first turn is decided (the start is random). */
export async function byTurn(a: Page, b: Page): Promise<[Page, Page]> {
  await expect(a.getByTestId('turn')).toBeVisible();
  await expect(b.getByTestId('turn')).toBeVisible();
  const mine = await a.getByTestId('turn').getAttribute('data-mine');
  return mine === 'true' ? [a, b] : [b, a];
}

export async function ask(page: Page, question: string): Promise<void> {
  await page.getByRole('button', { name: 'Ask a question' }).click();
  await page.getByRole('button', { name: question }).click();
  await expect(page.getByTestId('last-answer')).toBeVisible();
}

export async function guess(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Make a guess' }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: "Yes, that's my guess" }).click();
}
