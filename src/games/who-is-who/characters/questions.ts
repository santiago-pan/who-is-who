import type { AttributeKey, Attributes, Character, Collection } from '../engine/types';
import {
  CLOTHING_COLORS,
  EYE_COLORS,
  FACIAL_HAIR,
  GENDERS,
  HAIR_COLORS,
  HAIR_STYLES,
} from '../engine/validation';

export interface Question {
  /** Language-independent ID, e.g. `hairColor:brown` or `glasses:yes`. This is what travels over the wire. */
  id: string;
  attribute: AttributeKey;
  value: string | boolean;
}

/** Every value a guided question can ask about, in display order. */
const QUESTION_VALUES: { [K in AttributeKey]: readonly Attributes[K][] } = {
  gender: GENDERS,
  hairColor: HAIR_COLORS,
  hairStyle: HAIR_STYLES,
  eyeColor: EYE_COLORS,
  glasses: [true],
  hat: [true],
  facialHair: FACIAL_HAIR.filter((v) => v !== 'none'),
  freckles: [true],
  earrings: [true],
  clothingColor: CLOTHING_COLORS,
};

export const QUESTION_ATTRIBUTES = Object.keys(QUESTION_VALUES) as AttributeKey[];

export function questionId(attribute: AttributeKey, value: string | boolean): string {
  return `${attribute}:${value === true ? 'yes' : String(value)}`;
}

/** All candidate questions, whether or not they are useful for a given collection. */
export function allQuestions(): Question[] {
  return QUESTION_ATTRIBUTES.flatMap((attribute) =>
    QUESTION_VALUES[attribute].map((value) => ({
      id: questionId(attribute, value),
      attribute,
      value,
    })),
  );
}

export function matches(character: Character, question: Question): boolean {
  return character.attributes[question.attribute] === question.value;
}

/** Questions that split the collection: at least one character matches and at least one does not. */
export function buildQuestions(collection: Collection): Question[] {
  return allQuestions().filter((q) => {
    const yes = collection.characters.filter((c) => matches(c, q)).length;
    return yes > 0 && yes < collection.characters.length;
  });
}

/** IDs of the characters ruled out by an answer. */
export function ruledOut(collection: Collection, question: Question, answer: boolean): string[] {
  return collection.characters.filter((c) => matches(c, question) !== answer).map((c) => c.id);
}
