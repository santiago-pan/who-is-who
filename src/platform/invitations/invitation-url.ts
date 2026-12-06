import { gamePath } from '../localization/page-language';
import { normalizeRoomCode } from '../networking/room-manager';

const ROOM_PARAM = 'room';

/**
 * Builds the invitation link for a room from the page's own URL, so the game path
 * (`/who-is-who/`) and origin are always right, in production and in development.
 * Dev-only parameters such as `?transport=local` are kept so invited tabs match. The link
 * opens the game's own folder, not a language page (/zh/), so each player gets their language.
 */
export function buildInvitationUrl(roomCode: string, currentHref: string): string {
  const url = new URL(currentHref);
  url.hash = '';
  url.pathname = gamePath(url.pathname);
  const transport = url.searchParams.get('transport');
  url.search = '';
  url.searchParams.set(ROOM_PARAM, roomCode);
  if (transport) url.searchParams.set('transport', transport);
  return url.toString();
}

/** Room code carried by an invitation link, or null. */
export function readInvitation(currentHref: string): string | null {
  const raw = new URL(currentHref).searchParams.get(ROOM_PARAM);
  return raw ? normalizeRoomCode(raw) : null;
}

/** Removes the room parameter from the address bar without reloading. */
export function clearInvitation(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(ROOM_PARAM)) return;
  url.searchParams.delete(ROOM_PARAM);
  window.history.replaceState(null, '', url);
}
