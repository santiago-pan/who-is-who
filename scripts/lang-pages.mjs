// Writes the game's Chinese and Spanish pages after the build: dist/zh/index.html and
// dist/es/index.html, copies of dist/index.html with the search and share text in that
// language and data-page-lang set, which opens the game in it (page-language.ts).
// Asset URLs are absolute (/who-is-who/assets/…), so the copies load the same files.
// It also writes a readable introduction into every page's <div id="root"> (English
// included): the game's name, what it is, how to start and join on two devices, and links
// to the catalog and the other two-player game, from the app's own translations, so the
// page says what it is before the script runs. React replaces it with the home screen.
// Runs as part of `npm run build`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const GAME = 'who-is-who';
const PAGES = {
  zh: {
    name: '猜猜我是誰？',
    title: '猜猜我是誰？– 全家一起玩的免費雙人猜謎遊戲',
    description:
      '給孩子和全家人的免費雙人猜謎遊戲：選一個祕密角色，輪流問「是不是」的問題，搶在對方之前猜中他的角色。用兩支手機或平板，在同一個房間或相隔很遠都能玩。',
  },
  es: {
    name: '¿Quién es quién?',
    title: '¿Quién es quién? – Juego de adivinar gratis para dos jugadores',
    description:
      'Juego de adivinar gratis para niños y familias: elige un personaje secreto, haz preguntas de sí o no y adivina el del otro jugador antes de que adivine el tuyo. En dos móviles o tabletas, juntos o a distancia.',
  },
};
const SITE = 'https://games.onepanfamily.com';
const BRAND = 'One Pan Family Games';
const HTML_LANG = { zh: 'zh-Hant', es: 'es' };
const APP_LANG = { zh: 'zh-TW', es: 'es' }; // the app's own language ids (settings-store.ts)
const OG_LOCALE = { en: 'en_US', zh: 'zh_TW', es: 'es_ES' };

const OTHER_GAME = 'sea-battle';
const source = readFileSync('dist/index.html', 'utf8');
const CATALOG = { en: '/', zh: '/zh/', es: '/es/' };
const LOCALE = { en: 'en', zh: 'zh-TW', es: 'es' };
/** The same steps as HOW_TO_STEPS in the How to play dialog (components/dialogs.tsx). */
const HOW_TO_STEPS = ['howTo.step1', 'intro.join', 'howTo.step2', 'howTo.step3', 'howTo.step4', 'howTo.step5'];
const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The introduction in this page's language, from src/platform/localization/locales. */
function intro(lang) {
  const strings = JSON.parse(readFileSync(`src/platform/localization/locales/${LOCALE[lang]}.json`, 'utf8'));
  const t = (key) => {
    const value = key.split('.').reduce((o, k) => o?.[k], strings);
    if (typeof value !== 'string') throw new Error(`lang-pages: no ${key} in ${LOCALE[lang]}.json`);
    return text(value);
  };
  const here = lang === 'en' ? '' : `${lang}/`;
  return [
    '<main class="page-intro">',
    `<h1>${t('app.title')}</h1>`,
    `<p class="page-intro-tagline">${t('app.tagline')}</p>`,
    `<p>${t('about.intro')}</p>`,
    `<h2>${t('howTo.title')}</h2>`,
    `<p>${t('intro.devices')}</p>`,
    `<ol>${HOW_TO_STEPS.map((k) => `<li>${t(k)}</li>`).join('')}</ol>`,
    `<p>${t('about.relatedLead')} <a href="/${OTHER_GAME}/${here}">${t('about.relatedName')}</a></p>`,
    `<p><a href="${CATALOG[lang]}">${t('nav.catalog')}</a></p>`,
    '</main>',
  ].join('');
}
const withIntro = (html, lang) => swap(html, /<div id="root"><\/div>/, `<div id="root">${intro(lang)}</div>`);
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Replaces exactly one match, so a changed English page fails the build instead of shipping half-translated. */
function swap(html, pattern, replacement) {
  const matches = html.match(new RegExp(pattern.source, 'g')) ?? [];
  if (matches.length !== 1) throw new Error(`lang-pages: expected one match for ${pattern}, found ${matches.length}`);
  return html.replace(pattern, replacement);
}

for (const [lang, page] of Object.entries(PAGES)) {
  const url = `${SITE}/${GAME}/${lang}/`;
  let html = withIntro(source, lang);
  html = swap(html, /<html lang="en">/, `<html lang="${HTML_LANG[lang]}" data-page-lang="${APP_LANG[lang]}">`);
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${attr(page.title)} | ${BRAND}</title>`);
  html = swap(html, /<meta name="description" content="[^"]*"/, `<meta name="description" content="${attr(page.description)}"`);
  html = swap(html, /<link rel="canonical" href="[^"]*"/, `<link rel="canonical" href="${url}"`);
  html = swap(html, /<meta property="og:url" content="[^"]*"/, `<meta property="og:url" content="${url}"`);
  html = swap(html, /<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${attr(page.title)}"`);
  html = swap(html, /<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${attr(page.description)}"`);
  html = swap(html, /<meta property="og:locale" content="en_US" \/>/, `<meta property="og:locale" content="${OG_LOCALE[lang]}" />`);
  html = swap(html, new RegExp(`<meta property="og:locale:alternate" content="${OG_LOCALE[lang]}" />`), '<meta property="og:locale:alternate" content="en_US" />');
  html = swap(html, /<script type="application\/ld\+json">(.*?)<\/script>/, (_, json) => {
    const data = JSON.parse(json);
    data.alternateName = data.name;
    Object.assign(data, { name: page.name, url, description: page.description });
    data.isPartOf = { ...data.isPartOf, url: `${SITE}/${lang}/` };
    return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  });
  mkdirSync(`dist/${lang}`, { recursive: true });
  writeFileSync(`dist/${lang}/index.html`, html);
  console.log(`lang-pages: dist/${lang}/index.html`);
}

writeFileSync('dist/index.html', withIntro(source, 'en'));
console.log('lang-pages: dist/index.html (introduction)');
