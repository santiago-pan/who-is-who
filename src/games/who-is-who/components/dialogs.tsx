import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../platform/components/Button';
import { Dialog } from '../../../platform/components/Dialog';
import type { LoadedCollection } from '../characters';
import { QUESTION_ATTRIBUTES } from '../characters/questions';
import type { Character, HistoryEntry, Seat } from '../engine/types';
import styles from '../styles/game.module.css';
import { CharacterCard, CharacterGrid } from './CharacterGrid';

const ATTRIBUTE_ICONS: Record<string, string> = {
  gender: '🧑',
  hairColor: '🎨',
  hairStyle: '💇',
  eyeColor: '👁️',
  glasses: '👓',
  hat: '🧢',
  facialHair: '🧔',
  freckles: '✨',
  earrings: '💍',
  clothingColor: '👕',
};

export const questionKey = (questionId: string) => `question.${questionId.replace(':', '_')}`;

export function AnswerChip({ answer }: { answer: boolean }) {
  const { t } = useTranslation();
  return (
    <span className={`${styles.answer} ${answer ? styles.answerYes : styles.answerNo}`}>
      <span aria-hidden="true">{answer ? '✓' : '✗'}</span>
      {answer ? t('common.yes') : t('common.no')}
    </span>
  );
}

interface QuestionPickerProps {
  open: boolean;
  loaded: LoadedCollection;
  history: readonly HistoryEntry[];
  seat: Seat;
  onPick: (questionId: string) => void;
  onClose: () => void;
}

export function QuestionPicker({ open, loaded, history, seat, onPick, onClose }: QuestionPickerProps) {
  const { t } = useTranslation();
  const asked = new Map<string, boolean>();
  for (const entry of history) {
    if (entry.kind === 'question' && entry.by === seat) asked.set(entry.questionId, entry.answer);
  }
  return (
    <Dialog open={open} title={t('questions.title')} onClose={onClose}>
      {QUESTION_ATTRIBUTES.map((attribute) => {
        const questions = loaded.questions.filter((q) => q.attribute === attribute);
        if (!questions.length) return null;
        return (
          <fieldset key={attribute} className={styles.questionGroup}>
            <legend>
              <span aria-hidden="true">{ATTRIBUTE_ICONS[attribute]}</span>
              {t(`attribute.${attribute}`)}
            </legend>
            {questions.map((q) => {
              const answer = asked.get(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  className={styles.question}
                  disabled={answer !== undefined}
                  data-question={q.id}
                  onClick={() => onPick(q.id)}
                >
                  <span>{t(questionKey(q.id))}</span>
                  {answer !== undefined && <AnswerChip answer={answer} />}
                </button>
              );
            })}
          </fieldset>
        );
      })}
    </Dialog>
  );
}

interface GuessDialogProps {
  open: boolean;
  candidates: readonly Character[];
  opponentName: string;
  onGuess: (characterId: string) => void;
  onClose: () => void;
}

/** Two steps on purpose: pick, then confirm. A final guess can lose the round. */
export function GuessDialog({ open, candidates, opponentName, onGuess, onClose }: GuessDialogProps) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<Character | null>(null);
  const close = () => {
    setPicked(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      wide={!picked}
      title={picked ? t('guess.confirmTitle', { character: picked.name }) : t('guess.title')}
      onClose={close}
    >
      {picked ? (
        <div className={`${styles.stack} ${styles.center}`}>
          <div style={{ width: 150 }}>
            <CharacterCard character={picked} />
          </div>
          <p role="alert">
            <strong>{t('guess.warning')}</strong>
          </p>
          <div className={styles.row} style={{ width: '100%' }}>
            <Button onClick={() => setPicked(null)}>{t('common.back')}</Button>
            <Button
              variant="primary"
              onClick={() => {
                onGuess(picked.id);
                close();
              }}
            >
              {t('guess.confirm')}
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.stack}>
          <p className={styles.muted}>{t('guess.hint', { name: opponentName })}</p>
          <CharacterGrid characters={candidates} onPick={setPicked} compact />
        </div>
      )}
    </Dialog>
  );
}

/** The steps, in order; scripts/lang-pages.mjs writes the same ones into the page for search engines. */
export const HOW_TO_STEPS = ['howTo.step1', 'intro.join', 'howTo.step2', 'howTo.step3', 'howTo.step4', 'howTo.step5'];

export function HowToPlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} title={t('howTo.title')} onClose={onClose}>
      <p>{t('intro.devices')}</p>
      <ol className={styles.howTo}>
        {HOW_TO_STEPS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
    </Dialog>
  );
}
