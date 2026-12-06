import { describe, expect, it } from 'vitest';
import { gamePath, pathFor } from './page-language';

describe('language pages', () => {
  it('finds the game folder from any of its language pages', () => {
    expect(gamePath('/who-is-who/')).toBe('/who-is-who/');
    expect(gamePath('/who-is-who/zh/')).toBe('/who-is-who/');
    expect(gamePath('/who-is-who/es')).toBe('/who-is-who/');
    expect(gamePath('/who-is-who')).toBe('/who-is-who/');
  });

  it('gives Chinese and Spanish their own page, and English and Dutch the game folder', () => {
    expect(pathFor('/who-is-who/', 'zh-TW')).toBe('/who-is-who/zh/');
    expect(pathFor('/who-is-who/zh/', 'es')).toBe('/who-is-who/es/');
    expect(pathFor('/who-is-who/es/', 'en')).toBe('/who-is-who/');
    expect(pathFor('/who-is-who/zh/', 'nl')).toBe('/who-is-who/');
  });
});
