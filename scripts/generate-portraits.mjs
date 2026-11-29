/**
 * Generates character portraits with the OpenAI Images API from the same structured
 * attributes the game asks questions about.
 *
 *   node --env-file=.env scripts/generate-portraits.mjs ada bruno     # specific characters
 *   node --env-file=.env scripts/generate-portraits.mjs --all         # every missing one
 *   node --env-file=.env scripts/generate-portraits.mjs --all --reference art/portraits/classic/ada.webp
 *
 * Options: --force (regenerate existing), --quality low|medium|high, --model <id>,
 *          --reference <image> (keeps the set in one style via the edits endpoint),
 *          --print (show the prompts, call nothing).
 *
 * Costs money on your OpenAI account. The key is read from OPENAI_API_KEY and is never
 * printed. Originals are written to art/portraits/<collection>/ (not shipped as-is).
 * Every image must be checked by eye against its attributes before it is used.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const collection = JSON.parse(
  readFileSync(join(root, 'src/games/who-is-who/characters/classic.json'), 'utf8'),
);
const outDir = join(root, 'art/portraits', collection.id);

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => (flag(name) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const valueFlags = ['quality', 'model', 'reference'];
const ids = args.filter(
  (a, i) => !a.startsWith('--') && !valueFlags.includes(args[i - 1]?.slice(2)),
);

const model = option('model', process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2.6-sunburst');
const quality = option('quality', 'high');
const reference = option('reference', null);

/** Age is for visual variety only; gender here must match the character's gender attribute. */
const PERSONA = {
  ada: 'a woman in her thirties',
  bruno: 'a man in his thirties',
  chen: 'a man in his twenties',
  dalia: 'a woman in her twenties',
  emeka: 'a man in his twenties',
  freya: 'a young woman',
  gus: 'a man in his sixties',
  hana: 'a woman in her thirties',
  ivo: 'a man in his twenties',
  jade: 'a woman in her twenties',
  kofi: 'a man in his forties',
  lena: 'a woman in her forties',
  mateo: 'a man in his thirties',
  nora: 'a young woman',
  omar: 'a man in his thirties',
  priya: 'a woman in her thirties',
  quinn: 'a teenage boy',
  rosa: 'a woman in her sixties',
  sven: 'a man in his thirties',
  tara: 'a woman in her twenties',
  ugo: 'a man in his sixties',
  vera: 'a woman in her twenties',
  wim: 'a man in his twenties',
  yuki: 'a woman in her twenties',
};

// The persona must agree with the gender attribute the game asks about.
for (const character of collection.characters) {
  const persona = PERSONA[character.id] ?? '';
  const female = /\bwoman\b|\bgirl\b/.test(persona);
  if (!persona || female !== (character.attributes.gender === 'female')) {
    throw new Error(`Persona for ${character.id} does not match gender ${character.attributes.gender}`);
  }
}

const SKIN = ['light', 'light tan', 'medium brown', 'deep brown'];
const HAIR_COLOR = { black: 'black', brown: 'brown', blonde: 'blonde', red: 'bright ginger red', gray: 'silver gray' };
const HAIR_STYLE = {
  short: 'short straight hair, smooth and neatly combed, cut above the ears; the hair is NOT curly and NOT wavy',
  long: 'long straight hair falling past the shoulders',
  curly: 'voluminous, tightly curly hair',
};
const BACKDROP = { black: 'soft peach', brown: 'pale sky blue', blonde: 'soft lavender', red: 'pale mint green', gray: 'warm cream' };

export function promptFor(character) {
  const a = character.attributes;
  // "Curly" is its own answer in the game, so short hair must never read as curly.
  const style =
    a.hairStyle === 'short' && character.skinTone === 4
      ? 'very short, closely cropped buzz-cut hair forming a smooth even layer with no visible curls or coils'
      : HAIR_STYLE[a.hairStyle];
  const hair = `${HAIR_COLOR[a.hairColor]} ${style}`;
  const lines = [
    'Stylized 3D animated-film character portrait for a family guessing board game.',
    'Head and shoulders, facing the camera straight on, centered, friendly closed-mouth smile.',
    'Soft even studio lighting, smooth clean shapes, slightly oversized expressive eyes.',
    `Plain flat ${BACKDROP[a.hairColor]} background with nothing else in it. Square image. No text, no logos, no border.`,
    '',
    `The character is ${PERSONA[character.id] ?? 'an adult'} with ${SKIN[character.skinTone - 1]} skin.`,
    'Every one of the following details must be exactly right and clearly visible:',
    `- Hair: ${hair}.`,
    `- Eyes: large ${a.eyeColor} irises, the ${a.eyeColor} color clearly readable.`,
    a.glasses
      ? '- Glasses: wearing round black-framed glasses with clear lenses.'
      : '- Glasses: none. No glasses or sunglasses of any kind.',
    a.hat
      ? `- Hat: wearing an orange knit beanie with a pom-pom. The ${HAIR_COLOR[a.hairColor]} hair is still clearly visible below the hat.`
      : '- Hat: none. Bare head, no hat, cap, hood, headband or hair accessory.',
    a.facialHair === 'beard'
      ? `- Facial hair: a full, clearly visible ${HAIR_COLOR[a.hairColor]} beard covering the chin and jaw.`
      : a.facialHair === 'mustache'
        ? `- Facial hair: a thick ${HAIR_COLOR[a.hairColor]} mustache only. The chin and jaw are clean-shaven, no beard.`
        : '- Facial hair: none. Completely clean-shaven, smooth face, no stubble.',
    a.freckles
      ? '- Freckles: many clearly visible freckles across the cheeks and nose.'
      : '- Freckles: none. Smooth, even skin with no freckles or spots.',
    a.earrings
      ? '- Earrings: large gold hoop earrings on both ears, clearly visible and not hidden by hair.'
      : '- Earrings: none. Bare ears, no earrings or jewelry.',
    `- Clothes: a plain solid ${a.clothingColor} crew-neck sweater with no pattern, text or other colors.`,
  ];
  return lines.join('\n');
}

async function generate(character) {
  const prompt = promptFor(character);
  const headers = { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' };
  const common = { model, size: '1024x1024', quality, output_format: 'webp', output_compression: 90 };
  let url = 'https://api.openai.com/v1/images/generations';
  let body = { ...common, prompt };

  if (reference) {
    // Use an approved portrait as a style guide so the whole set looks like one family.
    const type = extname(reference).slice(1).replace('jpg', 'jpeg');
    const data = readFileSync(join(root, reference)).toString('base64');
    url = 'https://api.openai.com/v1/images/edits';
    body = {
      ...common,
      images: [{ image_url: `data:image/${type};base64,${data}` }],
      prompt:
        'Create a NEW, different character in exactly the same art style, rendering, lighting, ' +
        'framing and proportions as the reference image. Do not copy the person in the reference: ' +
        'only the style carries over.\n\n' +
        prompt,
    };
  }

  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const json = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${json.error?.message ?? 'request failed'}`);
  const file = join(outDir, `${character.id}.webp`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(json.data[0].b64_json, 'base64'));
  return { file, tokens: json.usage?.total_tokens };
}

const selected = flag('all')
  ? collection.characters
  : collection.characters.filter((c) => ids.includes(c.id));
const unknown = ids.filter((id) => !collection.characters.some((c) => c.id === id));
if (unknown.length || selected.length === 0) {
  console.error(unknown.length ? `Unknown character IDs: ${unknown.join(', ')}` : 'Name characters or pass --all.');
  process.exit(1);
}

if (flag('print')) {
  for (const character of selected) console.log(`--- ${character.id}\n${promptFor(character)}\n`);
  process.exit(0);
}
if (!process.env.OPENAI_API_KEY) {
  console.error('OPENAI_API_KEY is not set. Add it to .env and run with: node --env-file=.env …');
  process.exit(1);
}

let failed = 0;
for (const character of selected) {
  const file = join(outDir, `${character.id}.webp`);
  if (existsSync(file) && !flag('force')) {
    console.log(`skip  ${character.id} (exists; use --force to regenerate)`);
    continue;
  }
  try {
    const result = await generate(character);
    console.log(`done  ${character.id} -> ${result.file} (${result.tokens ?? '?'} tokens)`);
  } catch (error) {
    failed++;
    console.error(`FAIL  ${character.id}: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
