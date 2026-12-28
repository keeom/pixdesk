import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { icons as phosphorIcons } from '@phosphor-icons/core';

const VIRTUAL_ID = 'virtual:elements-catalog';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const require = createRequire(import.meta.url);

/**
 * Compact entries for the editor's Elements panel:
 * id, label, keywords (English + Spanish), width, height (viewBox), body (inner SVG).
 */
function phosphorEntries() {
  return phosphorIcons.map(({ name, tags, categories }) => {
    const file = require.resolve(`@phosphor-icons/core/fill/${name}-fill.svg`);
    const svg = fs.readFileSync(file, 'utf8');
    const inner = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
    return {
      id: `icon:${name}`,
      label: name.replace(/-/g, ' '),
      keywords: [...tags, ...categories].filter((tag) => !tag.startsWith('*')).join(' '),
      width: 256,
      height: 256,
      body: `<g fill="currentColor">${inner}</g>`,
    };
  });
}

function emojiEntries() {
  const { icons, width = 32, height = 32 } = require('@iconify-json/fluent-emoji-flat/icons.json');
  const chars = require('@iconify-json/fluent-emoji-flat/chars.json');
  const english = new Map(require('emojibase-data/en/compact.json').map((e) => [e.hexcode, e]));
  const entries = [];
  for (const es of require('emojibase-data/es/compact.json')) {
    const code = es.hexcode.toLowerCase();
    const name = chars[code] || chars[code.replace(/-fe0f/g, '')];
    const icon = name && icons[name];
    if (!icon) continue;
    const en = english.get(es.hexcode);
    entries.push({
      id: `emoji:${name}`,
      label: es.label,
      keywords: [en?.label, ...(en?.tags || []), ...(es.tags || [])].filter(Boolean).join(' '),
      width: icon.width || width,
      height: icon.height || height,
      body: icon.body,
    });
  }
  return entries;
}

const regionEs = new Intl.DisplayNames('es', { type: 'region', fallback: 'none' });
const regionEn = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });

/** Flags that are not a country code: [Spanish label, extra search words]. */
const SPECIAL_FLAGS = {
  'gb-eng': ['Inglaterra', 'england'],
  'gb-sct': ['Escocia', 'scotland'],
  'gb-wls': ['Gales', 'wales'],
  'gb-nir': ['Irlanda del Norte', 'northern ireland'],
  'es-ct': ['Cataluña', 'catalonia catalunya'],
  'es-ga': ['Galicia', 'galicia'],
  'es-pv': ['País Vasco', 'basque country euskadi'],
  'es-as': ['Asturias', 'asturias'],
  'es-cn': ['Islas Canarias', 'canary islands'],
  'ca-qc': ['Quebec', 'quebec'],
  'us-ca': ['California', 'california'],
  'us-tx': ['Texas', 'texas'],
  'us-hi': ['Hawái', 'hawaii'],
  'us-ny': ['Nueva York', 'new york'],
  'us-fl': ['Florida', 'florida'],
  nato: ['OTAN', 'nato'],
  arab: ['Liga Árabe', 'arab league'],
  asean: ['ASEAN', 'asean'],
  kurdistan: ['Kurdistán', 'kurdistan'],
  olympics: ['Juegos Olímpicos', 'olympics olimpiadas'],
  checkered: ['Bandera a cuadros', 'checkered racing carreras meta formula 1'],
  pirate: ['Pirata', 'pirate calavera'],
  'jolly-roger': ['Pirata (Jolly Roger)', 'pirate calavera'],
  lgbt: ['Orgullo LGBT', 'pride rainbow arcoiris gay'],
  'lgbt-progress': ['Orgullo progreso', 'pride lgbt progress arcoiris'],
  'lgbt-transgender': ['Orgullo trans', 'pride lgbt transgender'],
  wiphala: ['Wiphala', 'andes indigena'],
  earth: ['Tierra', 'earth planeta mundo'],
  mars: ['Marte', 'mars planeta'],
};

/** Everyday names that the standard region names do not include. */
const REGION_ALIASES = {
  US: 'usa eeuu eua america gringo',
  GB: 'uk inglaterra gran bretana great britain england',
  NL: 'holanda holland',
  KR: 'corea',
  KP: 'corea',
  CZ: 'republica checa czech republic',
  TR: 'turquia turkey',
  EU: 'europa europe',
  UN: 'onu',
  CI: 'ivory coast',
  AE: 'emiratos dubai uae',
};

function flagEntries(iconSet, { idPrefix, suffix, nameSuffix, extra }) {
  const { icons, width, height } = require(`@iconify-json/${iconSet}/icons.json`);
  const entries = [];
  for (const [name, icon] of Object.entries(icons)) {
    if (!name.endsWith(nameSuffix)) continue;
    const code = name.slice(0, name.length - nameSuffix.length);
    const region = /^[a-z]{2}$/.test(code) ? code.toUpperCase() : null;
    const special = SPECIAL_FLAGS[code];
    const label = special ? special[0] : region && regionEs.of(region);
    if (!label) continue; // languages, minor regions, placeholders
    const words = special ? special[1] : `${regionEn.of(region)} ${code} ${REGION_ALIASES[region] || ''}`;
    entries.push({
      id: `${idPrefix}:${code}`,
      label: `${label}${suffix}`,
      keywords: `${words} bandera flag pais country ${extra}`,
      width: icon.width || width,
      height: icon.height || height,
      body: icon.body,
    });
  }
  return entries.sort((a, b) => a.label.localeCompare(b.label, 'es'));
}

/** A few logos embed very detailed drawings; skip them to keep the catalog small. */
const MAX_LOGO_LENGTH = 50_000;
/** Renders as an empty image. */
const BROKEN_LOGOS = new Set(['million-icon']);

function logoEntries() {
  const { icons, width: defaultWidth, height: defaultHeight } = require('@iconify-json/logos/icons.json');
  return Object.entries(icons)
    .filter(([name, icon]) => icon.body.length <= MAX_LOGO_LENGTH && !BROKEN_LOGOS.has(name))
    .map(([name, icon]) => {
      const { left = 0, top = 0, width = defaultWidth, height = defaultHeight, body } = icon;
      return {
        id: `logo:${name}`,
        label: name.replace(/-/g, ' '),
        keywords: 'logo marca brand',
        width,
        height,
        body: left || top ? `<g transform="translate(${-left} ${-top})">${body}</g>` : body,
      };
    });
}

/** Vite plugin: builds the catalog from the npm packages, so only what the panel needs is shipped. */
export default function elementsCatalog() {
  return {
    name: 'keeaksha-elements-catalog',
    resolveId: (id) => (id === VIRTUAL_ID ? RESOLVED_ID : null),
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const json = JSON.stringify({
        icons: phosphorEntries(),
        flags: [
          ...flagEntries('flag', { idPrefix: 'flag', suffix: '', nameSuffix: '-4x3', extra: '' }),
          ...flagEntries('circle-flags', {
            idPrefix: 'flag-round',
            suffix: ' (redonda)',
            nameSuffix: '',
            extra: 'redonda circulo round circle',
          }),
        ],
        logos: logoEntries(),
        emoji: emojiEntries(),
      });
      // Empty map: otherwise the dev server embeds a second copy of the data.
      return { code: `export default JSON.parse(${JSON.stringify(json)});`, map: { mappings: '' } };
    },
  };
}
