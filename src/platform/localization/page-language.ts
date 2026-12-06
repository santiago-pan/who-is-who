import type { Language } from '../settings/settings-store';

/**
 * Each game has a page per language for search engines: the game's folder (English),
 * and zh/ and es/ below it, written by scripts/lang-pages.mjs. Dutch has no page of its
 * own and uses the English one.
 */
const PAGE_FOLDER: Partial<Record<Language, string>> = { 'zh-TW': 'zh', es: 'es' };

/** The language the page was opened in (/zh/ or /es/), or null on the English page. */
export function pageLanguage(): Language | null {
  const lang = typeof document === 'undefined' ? undefined : document.documentElement.dataset.pageLang;
  return lang === 'zh-TW' || lang === 'es' ? lang : null;
}

/** The game's own folder for a path that may be one of its language pages: /who-is-who/zh/ → /who-is-who/. */
export function gamePath(pathname: string): string {
  return pathname.replace(/\/(zh|es)\/?$/, '/').replace(/\/?$/, '/');
}

/** The path of the game's page in this language. */
export function pathFor(pathname: string, language: Language): string {
  const folder = PAGE_FOLDER[language];
  return gamePath(pathname) + (folder ? `${folder}/` : '');
}

/** Moves the address bar to the page in this language, without reloading. */
export function syncAddress(language: Language): void {
  const { pathname, search, hash } = window.location;
  const path = pathFor(pathname, language);
  if (path !== pathname) window.history.replaceState(window.history.state, '', path + search + hash);
}
