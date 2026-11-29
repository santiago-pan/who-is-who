/** Folder under public/ that holds one optimized WebP per character. */
export const PORTRAIT_DIR = 'portraits';

/**
 * URL of a character's portrait. Built from Vite's base path so it resolves under
 * /who-is-who/ in production and never from the domain root.
 */
export function portraitUrl(characterId: string, collectionId = 'classic'): string {
  return `${import.meta.env.BASE_URL}${PORTRAIT_DIR}/${collectionId}/${characterId}.webp`;
}
