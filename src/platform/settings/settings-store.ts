import { create } from 'zustand';
import { pageLanguage } from '../localization/page-language';
import { loadJson, saveJson } from './storage';

const KEY = 'opf.settings';

export const LANGUAGES = ['en', 'zh-TW', 'nl', 'es'] as const;
export type Language = (typeof LANGUAGES)[number];

interface Persisted {
  language: Language;
  muted: boolean;
  playerName: string;
  autoEliminate: boolean;
}

interface SettingsStore extends Persisted {
  set(patch: Partial<Persisted>): void;
}

const DEFAULTS: Persisted = { language: 'en', muted: false, playerName: '', autoEliminate: true };

function load(): Persisted {
  const saved = typeof localStorage === 'undefined' ? null : loadJson<Partial<Persisted>>(localStorage, KEY);
  // The Chinese and Spanish pages (/zh/, /es/) always open in their language.
  const language = pageLanguage() ?? LANGUAGES.find((l) => l === saved?.language) ?? DEFAULTS.language;
  return { ...DEFAULTS, ...saved, language };
}

/** Per-device preferences, shared by every game on the platform. Stored in localStorage. */
export const useSettings = create<SettingsStore>((set, get) => ({
  ...load(),
  set(patch) {
    set(patch);
    const { language, muted, playerName, autoEliminate } = get();
    saveJson(localStorage, KEY, { language, muted, playerName, autoEliminate });
  },
}));
