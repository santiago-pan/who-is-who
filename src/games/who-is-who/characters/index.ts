import type { Character, Collection } from '../engine/types';
import { collectionSchema } from '../engine/validation';
import classicJson from './classic.json';
import { allQuestions, buildQuestions, matches, QUESTION_ATTRIBUTES, type Question } from './questions';

export interface LoadedCollection {
  collection: Collection;
  byId: ReadonlyMap<string, Character>;
  questions: Question[];
  questionById: ReadonlyMap<string, Question>;
}

function load(raw: unknown): LoadedCollection {
  const collection = collectionSchema.parse(raw);
  const questions = buildQuestions(collection);
  return {
    collection,
    byId: new Map(collection.characters.map((c) => [c.id, c])),
    questions,
    questionById: new Map(questions.map((q) => [q.id, q])),
  };
}

const COLLECTIONS: Record<string, LoadedCollection> = {
  classic: load(classicJson),
};

export const DEFAULT_COLLECTION_ID = 'classic';
export const COLLECTION_IDS = Object.keys(COLLECTIONS);

export function getCollection(id: string): LoadedCollection {
  const found = COLLECTIONS[id];
  if (!found) throw new Error(`Unknown character collection: ${id}`);
  return found;
}

/** Returns a list of human-readable problems; empty when the collection is valid. */
export function validateCollection(raw: unknown): string[] {
  const parsed = collectionSchema.safeParse(raw);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  }
  const problems: string[] = [];
  const { characters } = parsed.data;

  const ids = new Set<string>();
  const names = new Set<string>();
  const signatures = new Map<string, string>();
  for (const c of characters) {
    if (ids.has(c.id)) problems.push(`Duplicate character ID: ${c.id}`);
    ids.add(c.id);
    if (names.has(c.name)) problems.push(`Duplicate character name: ${c.name}`);
    names.add(c.name);
    const signature = QUESTION_ATTRIBUTES.map((k) => String(c.attributes[k])).join('|');
    const twin = signatures.get(signature);
    if (twin) problems.push(`${c.id} has the same attributes as ${twin}`);
    signatures.set(signature, c.id);
  }

  for (const q of allQuestions()) {
    const yes = characters.filter((c) => matches(c, q)).length;
    if (yes === 0) problems.push(`Question ${q.id} has no positive match`);
    if (yes === characters.length) problems.push(`Question ${q.id} has no negative match`);
    // A question that singles out one character makes that character too easy to identify.
    if (yes === 1) problems.push(`Question ${q.id} identifies a single character`);
  }
  return problems;
}
