import type { Character } from '../engine/types';
import styles from '../styles/game.module.css';
import { Portrait } from './Portrait';

interface CharacterCardProps {
  character: Character;
  eliminated?: boolean;
  selected?: boolean;
  label?: string;
  onClick?: () => void;
}

export function CharacterCard({ character, eliminated, selected, label, onClick }: CharacterCardProps) {
  const classes = [styles.card, eliminated && styles.cardDown, selected && styles.cardSelected]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      <span className={styles.cardArt}>
        <Portrait character={character} className={styles.portrait} />
        {eliminated && (
          // A shape, not just dimming: the eliminated state never relies on color alone.
          <svg className={styles.cross} viewBox="0 0 100 100" aria-hidden="true">
            <path d="M22 22L78 78M78 22L22 78" />
          </svg>
        )}
      </span>
      <span className={styles.cardName}>{character.name}</span>
    </>
  );
  if (!onClick) return <div className={classes}>{content}</div>;
  return (
    <button
      type="button"
      className={classes}
      onClick={onClick}
      aria-label={label ?? character.name}
      aria-pressed={eliminated ?? selected ?? undefined}
      data-character={character.id}
    >
      {content}
    </button>
  );
}

interface CharacterGridProps {
  characters: readonly Character[];
  eliminated?: readonly string[];
  selectedId?: string | null;
  labelFor?: (character: Character, eliminated: boolean) => string;
  onPick?: (character: Character) => void;
  compact?: boolean;
}

export function CharacterGrid({
  characters,
  eliminated = [],
  selectedId,
  labelFor,
  onPick,
  compact,
}: CharacterGridProps) {
  return (
    <ul className={`${styles.grid} ${compact ? styles.gridCompact : ''}`}>
      {characters.map((character) => {
        const isDown = eliminated.includes(character.id);
        return (
          <li key={character.id}>
            <CharacterCard
              character={character}
              eliminated={eliminated.length || !onPick ? isDown : undefined}
              selected={selectedId === undefined ? undefined : selectedId === character.id}
              label={labelFor?.(character, isDown)}
              onClick={onPick ? () => onPick(character) : undefined}
            />
          </li>
        );
      })}
    </ul>
  );
}
