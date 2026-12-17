import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGE_NAMES } from '../localization/i18n';
import { LANGUAGES, useSettings, type Language } from '../settings/settings-store';
import styles from './ui.module.css';

/** Language menu: a button that opens a small list, styled like the rest of the game. */
export function LanguageSelect() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const set = useSettings((s) => s.set);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // Start on the current language so arrow keys move from there.
    root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    items[(index + step + items.length) % items.length]?.focus();
  };

  return (
    <div className={styles.menu} ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('settings.language')}: ${LANGUAGE_NAMES[language]}`}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">🌐</span>
        <span lang={language}>{LANGUAGE_NAMES[language]}</span>
        <span aria-hidden="true" className={`${styles.caret} ${open ? styles.caretOpen : ''}`}>
          ▾
        </span>
      </button>
      {open && (
        <ul className={styles.menuList} role="menu" aria-label={t('settings.language')}>
          {LANGUAGES.map((code: Language) => (
            <li key={code} role="none">
              <button
                type="button"
                role="menuitemradio"
                aria-checked={code === language}
                className={styles.menuItem}
                lang={code}
                onClick={() => {
                  set({ language: code });
                  close(true);
                }}
              >
                <span>{LANGUAGE_NAMES[code]}</span>
                <span aria-hidden="true" className={styles.menuTick}>
                  ✓
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SoundToggle() {
  const { t } = useTranslation();
  const muted = useSettings((s) => s.muted);
  const set = useSettings((s) => s.set);
  return (
    <button
      type="button"
      className={styles.iconButton}
      aria-pressed={!muted}
      aria-label={muted ? t('settings.unmute') : t('settings.mute')}
      title={muted ? t('settings.unmute') : t('settings.mute')}
      onClick={() => set({ muted: !muted })}
    >
      <span aria-hidden="true">{muted ? '🔇' : '🔊'}</span>
    </button>
  );
}

/** The games catalog in this language: /zh/ and /es/ have their own, Dutch uses the English one. */
export function catalogPath(language: Language): string {
  return language === 'zh-TW' ? '/zh/' : language === 'es' ? '/es/' : '/';
}

/** Top bar shared by every screen (and, later, every game on the platform). */
export function AppHeader({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  return (
    <header className={styles.header}>
      <a className={styles.brand} href={catalogPath(language)} title={t('nav.catalog')}>
        <span className={styles.brandMark} aria-hidden="true">
          ?
        </span>
        <span className={styles.brandName}>{t('app.brand')}</span>
      </a>
      <div className={styles.headerTools}>
        {children}
        <LanguageSelect />
        <SoundToggle />
      </div>
    </header>
  );
}
