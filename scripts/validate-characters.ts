/**
 * Validates every character collection:
 *  - unique IDs, names and attribute combinations
 *  - every guided question has both positive and negative matches
 *  - no question singles out one character
 *
 *  - every character has an optimized portrait in public/portraits/<collection>/
 *
 * Whether a portrait actually shows its attributes can only be checked by eye.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateCollection } from '../src/games/who-is-who/characters';

const dir = join(import.meta.dirname, '../src/games/who-is-who/characters');
let failed = false;

for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
  const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
    id: string;
    characters: Array<{ id: string }>;
  };
  const problems = validateCollection(raw);
  for (const character of raw.characters ?? []) {
    const portrait = join(import.meta.dirname, '../public/portraits', raw.id, `${character.id}.webp`);
    if (!existsSync(portrait)) problems.push(`Missing portrait: public/portraits/${raw.id}/${character.id}.webp`);
  }
  if (problems.length === 0) {
    console.log(`✓ ${file}`);
  } else {
    failed = true;
    console.error(`✗ ${file}`);
    for (const problem of problems) console.error(`    ${problem}`);
  }
}

process.exit(failed ? 1 : 0);
