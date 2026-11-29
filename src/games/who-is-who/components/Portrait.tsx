import { useState } from 'react';
import { portraitUrl } from '../characters/portraits';
import type { Attributes, Character } from '../engine/types';

/**
 * Portraits are illustrated images (public/portraits/<collection>/<id>.webp), generated
 * from each character's structured attributes and checked by hand against them.
 *
 * `DrawnPortrait` is the fallback when an image is missing or fails to load: a simple
 * SVG drawn from the same attributes. It cannot show gender, so it is a safety net,
 * not a replacement.
 */

const SKIN = ['#ffdcc2', '#f1c39b', '#c98e62', '#8d5a3b'];
const SKIN_SHADE = ['#eebd9c', '#dba77c', '#a97247', '#6f4329'];

const HAIR: Record<Attributes['hairColor'], string> = {
  black: '#2a2430',
  brown: '#7a4a25',
  blonde: '#f2cf5b',
  red: '#d9542b',
  gray: '#b9bcc6',
};
const BROW: Record<Attributes['hairColor'], string> = {
  black: '#2a2430',
  brown: '#5c3618',
  blonde: '#b8912b',
  red: '#a63d1c',
  gray: '#7f8390',
};
/** Backdrops chosen to contrast with each hair color. */
const BACKDROP: Record<Attributes['hairColor'], string> = {
  black: '#ffe3d3',
  brown: '#dff3ff',
  blonde: '#e3e0ff',
  red: '#dff5e6',
  gray: '#ffe9c7',
};
const EYES: Record<Attributes['eyeColor'], string> = {
  brown: '#6b3f1d',
  blue: '#2f8de4',
  green: '#2fa864',
};
const CLOTHES: Record<Attributes['clothingColor'], string> = {
  red: '#e5484d',
  blue: '#3b82f6',
  green: '#2faa5f',
  yellow: '#f6c343',
  purple: '#8b5cf6',
};

const INK = '#2b2540';

const CURLS_TOP: Array<[number, number]> = [
  [33, 27],
  [41, 21],
  [50, 19],
  [59, 21],
  [67, 27],
];
const CURLS_SIDE: Array<[number, number]> = [
  [27, 36],
  [73, 36],
  [25, 47],
  [75, 47],
  [27, 57],
  [73, 57],
];

function Hair({ a, layer }: { a: Attributes; layer: 'back' | 'front' }) {
  const fill = HAIR[a.hairColor];
  if (layer === 'back') {
    if (a.hairStyle === 'long') {
      return <path d="M23 46Q23 15 50 15Q77 15 77 46L80 84Q65 78 50 78Q35 78 20 84Z" fill={fill} />;
    }
    if (a.hairStyle === 'curly') {
      return (
        <g fill={fill}>
          {CURLS_SIDE.map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="8.5" />
          ))}
        </g>
      );
    }
    return null;
  }

  if (a.hat) {
    // The hat covers the crown; only short hair needs sideburns to stay visible.
    if (a.hairStyle !== 'short') return null;
    return (
      <g fill={fill}>
        <path d="M28.6 35L28.6 47Q32 44 33 35Z" />
        <path d="M71.4 35L71.4 47Q68 44 67 35Z" />
      </g>
    );
  }
  if (a.hairStyle === 'curly') {
    return (
      <g fill={fill}>
        {CURLS_TOP.map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="8.5" />
        ))}
      </g>
    );
  }
  if (a.hairStyle === 'long') {
    return <path d="M28 44Q26 17 50 17Q74 17 72 44Q66 27 50 29Q40 28 34 33Q30 37 28 44Z" fill={fill} />;
  }
  return <path d="M28.5 41Q26 17 50 17Q74 17 71.5 41Q66 28 50 28Q34 28 28.5 41Z" fill={fill} />;
}

interface PortraitProps {
  character: Character;
  className?: string;
}

export function Portrait({ character, className }: PortraitProps) {
  const [failed, setFailed] = useState(false);
  if (failed) return <DrawnPortrait character={character} className={className} />;
  return (
    <img
      className={className}
      src={portraitUrl(character.id)}
      alt=""
      width={512}
      height={512}
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

export function DrawnPortrait({ character, className }: PortraitProps) {
  const a = character.attributes;
  const skin = SKIN[character.skinTone - 1] ?? SKIN[0];
  const shade = SKIN_SHADE[character.skinTone - 1] ?? SKIN_SHADE[0];
  const hair = HAIR[a.hairColor];

  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect width="100" height="100" fill={BACKDROP[a.hairColor]} />
      <Hair a={a} layer="back" />

      {/* Shoulders, collar and neck */}
      <path d="M12 100Q12 78 38 73L62 73Q88 78 88 100Z" fill={CLOTHES[a.clothingColor]} />
      <path d="M40 73Q50 84 60 73Z" fill={skin} />
      <rect x="43" y="60" width="14" height="15" rx="4" fill={shade} />

      {/* Head */}
      <circle cx="28.5" cy="46" r="4.6" fill={skin} />
      <circle cx="71.5" cy="46" r="4.6" fill={skin} />
      <ellipse cx="50" cy="44" rx="21.5" ry="24" fill={skin} />
      <Hair a={a} layer="front" />

      {/* Face */}
      <g stroke={BROW[a.hairColor]} strokeWidth="2" strokeLinecap="round" fill="none">
        <path d="M36.5 37Q41 34.5 45.5 37" />
        <path d="M54.5 37Q59 34.5 63.5 37" />
      </g>
      {[41, 59].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy="44" rx="4.4" ry="4.8" fill="#fff" />
          <circle cx={cx} cy="44.4" r="3.1" fill={EYES[a.eyeColor]} />
          <circle cx={cx} cy="44.4" r="1.3" fill={INK} />
          <circle cx={cx + 1.1} cy="43.2" r="0.8" fill="#fff" />
        </g>
      ))}
      <path d="M50 47Q47.4 53 50.4 54" stroke={shade} strokeWidth="1.8" strokeLinecap="round" fill="none" />

      {a.freckles && (
        <g fill="#b0602a" opacity="0.75">
          {[
            [33.5, 51.5],
            [36.5, 53.5],
            [32.5, 55],
            [66.5, 51.5],
            [63.5, 53.5],
            [67.5, 55],
          ].map(([cx, cy]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1" />
          ))}
        </g>
      )}

      {a.facialHair === 'beard' && (
        <path
          d="M28.6 47Q29 70 50 72Q71 70 71.4 47Q68 57 59 55.5Q54 52.5 50 55Q46 52.5 41 55.5Q32 57 28.6 47Z"
          fill={hair}
        />
      )}
      <path
        d="M43.5 59.5Q50 65 56.5 59.5"
        stroke={a.facialHair === 'beard' ? '#fff' : '#8f3340'}
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      {a.facialHair === 'mustache' && (
        <path d="M39.5 57.5Q45 51.5 50 55.5Q55 51.5 60.5 57.5Q54.5 59 50 57Q45.5 59 39.5 57.5Z" fill={hair} />
      )}

      {a.glasses && (
        <g stroke={INK} strokeWidth="2" fill="rgba(255,255,255,0.28)">
          <circle cx="41" cy="44" r="7.2" />
          <circle cx="59" cy="44" r="7.2" />
          <path d="M48.2 44L51.8 44M33.8 43L28.5 41.5M66.2 43L71.5 41.5" fill="none" strokeLinecap="round" />
        </g>
      )}

      {a.earrings && (
        <g fill="#f5b301" stroke="#a87400" strokeWidth="0.8">
          <circle cx="28" cy="53.5" r="2.8" />
          <circle cx="72" cy="53.5" r="2.8" />
        </g>
      )}

      {a.hat && (
        <g>
          <path d="M27 33Q26 9 50 9Q74 9 73 33Z" fill="#f2762e" />
          <rect x="24.5" y="29" width="51" height="8" rx="4" fill="#c4521a" />
          <circle cx="50" cy="8.5" r="5" fill="#fff4e6" stroke="#c4521a" strokeWidth="1" />
        </g>
      )}
    </svg>
  );
}
