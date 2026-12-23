// -----------------------------------------------------------------------------
// Gladys devices: one per computer an ActivityWatch server reports.
//
// Identity: `computer` / `<hostname>`, the host name the watchers give their
// buckets (never the address of the server, which may change, nor the name
// of the device in Gladys): one computer keeps its device when its server
// moves, and the same computer seen by two servers is one device.
//
// Features (category/type couples of the core table, test/gladys-rules.test.js):
//   - at the keyboard: presence-sensor/binary, 1 = active, 0 = away (the
//     ActivityWatch AFK watcher, 3 minutes without input by default), or
//     computer off (no recent data);
//   - foreground application: text/text;
//   - window title: text/text, only when the option is on (privacy);
//   - active time today: duration/integer, in minutes;
//   - time in the chosen category today: duration/integer, only when a
//     category is set. Its id carries the category: another category is
//     another feature, not the history of the first one going on.
//
// The devices are published with should_poll: false: the integration reads the
// servers on its own timer (src/hub.js), every 10 to 60 seconds.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';
import { createHash } from 'node:crypto';
import { minutes } from './aw/model.js';
import { NONE, pick } from './texts.js';

export const COMPUTER_TYPE = 'computer';

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  PRESENCE: 'presence',
  APP: 'app',
  TITLE: 'title',
  ACTIVE_TODAY: 'active_today',
  CATEGORY_PREFIX: 'category-',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.PRESENCE]: 'At the keyboard',
    [FEATURE_KEYS.APP]: 'Foreground application',
    [FEATURE_KEYS.TITLE]: 'Window title',
    [FEATURE_KEYS.ACTIVE_TODAY]: 'Active time today',
    category: (name) => `Time in ${name} today`,
  },
  fr: {
    [FEATURE_KEYS.PRESENCE]: 'Au clavier',
    [FEATURE_KEYS.APP]: 'Application au premier plan',
    [FEATURE_KEYS.TITLE]: 'Titre de la fenêtre',
    [FEATURE_KEYS.ACTIVE_TODAY]: "Temps d'activité aujourd'hui",
    category: (name) => `Temps ${name} aujourd'hui`,
  },
  de: {
    [FEATURE_KEYS.PRESENCE]: 'An der Tastatur',
    [FEATURE_KEYS.APP]: 'Anwendung im Vordergrund',
    [FEATURE_KEYS.TITLE]: 'Fenstertitel',
    [FEATURE_KEYS.ACTIVE_TODAY]: 'Aktive Zeit heute',
    category: (name) => `Zeit in ${name} heute`,
  },
  es: {
    [FEATURE_KEYS.PRESENCE]: 'Ante el teclado',
    [FEATURE_KEYS.APP]: 'Aplicación en primer plano',
    [FEATURE_KEYS.TITLE]: 'Título de la ventana',
    [FEATURE_KEYS.ACTIVE_TODAY]: 'Tiempo activo hoy',
    category: (name) => `Tiempo en ${name} hoy`,
  },
};

const MAX_TEXT = 255;

/**
 * Characters external ids allow. A name that loses more than its case (accents,
 * other scripts, spaces) gets a short hash of the original, so that two such
 * names never share an id.
 */
export function slug(value) {
  const raw = String(value);
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (base && base === raw.toLowerCase()) {
    return base;
  }
  const hash = createHash('sha1').update(raw.toLowerCase()).digest('hex').slice(0, 8);
  return base ? `${base}-${hash}` : hash;
}

export const computerIds = (gladys, hostname) => gladys.externalIds(COMPUTER_TYPE, slug(hostname));

/** "Work > Programming" in a feature name (40 characters for the whole name). */
const categoryLabel = (path) => {
  const text = path.join(' > ');
  return text.length > 18 ? `${text.slice(0, 17).trimEnd()}…` : text;
};

export const categoryKey = (path) => `${FEATURE_KEYS.CATEGORY_PREFIX}${slug(path.join('-'))}`;

const presenceFeature = {
  key: FEATURE_KEYS.PRESENCE,
  category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
  type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
  min: 0,
  max: 1,
};

const textFeature = (key) => ({
  key,
  category: DEVICE_FEATURE_CATEGORIES.TEXT,
  type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
  // NOT NULL in the core, even for a text (422 on "Add to Gladys" without them).
  min: 0,
  max: 0,
  isText: true,
});

const durationFeature = (key) => ({
  key,
  category: DEVICE_FEATURE_CATEGORIES.DURATION,
  type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
  unit: DEVICE_FEATURE_UNITS.MINUTES,
  // Display bounds: a day (the core never applies them on write).
  min: 0,
  max: 1440,
});

/** The features of a computer, for the options of the configuration. */
export function featureList({ showTitle, category }) {
  const list = [presenceFeature, textFeature(FEATURE_KEYS.APP)];
  if (showTitle) {
    list.push(textFeature(FEATURE_KEYS.TITLE));
  }
  list.push(durationFeature(FEATURE_KEYS.ACTIVE_TODAY));
  if (category.length > 0) {
    list.push({ ...durationFeature(categoryKey(category)), isCategory: true });
  }
  return list;
}

/**
 * @param {object} gladys
 * @param {string} hostname
 * @param {{ showTitle: boolean, category: string[], language: string }} config
 */
export function buildComputer(gladys, hostname, config) {
  const ids = computerIds(gladys, hostname);
  const names = NAMES[config.language] ?? NAMES.en;
  return {
    name: hostname.slice(0, 60),
    external_id: ids.device,
    should_poll: false,
    features: featureList(config).map(({ key, isText, isCategory, ...definition }) => ({
      ...definition,
      name: isCategory ? names.category(categoryLabel(config.category)) : names[key],
      external_id: ids.feature(key),
      read_only: true,
      has_feedback: false,
      // The window title changes all day long: no history for it.
      keep_history: !(isText && key === FEATURE_KEYS.TITLE),
    })),
  };
}

const text = (value, language) => (value || pick(NONE, language)).slice(0, MAX_TEXT);

/**
 * The states of every feature of a computer, in the `publishStates` format.
 * @param {object} gladys
 * @param {object} computer the hub's view: hostname, presence, window, totals
 * @param {object} config
 */
export function computerStates(gladys, computer, config) {
  const ids = computerIds(gladys, computer.hostname);
  const states = [];
  for (const feature of featureList(config)) {
    const id = ids.feature(feature.key);
    let value;
    if (feature.key === FEATURE_KEYS.PRESENCE) {
      value = computer.presence.active ? 1 : 0;
    } else if (feature.key === FEATURE_KEYS.APP) {
      value = text(computer.window.app, config.language);
    } else if (feature.key === FEATURE_KEYS.TITLE) {
      value = text(computer.window.title, config.language);
    } else if (feature.key === FEATURE_KEYS.ACTIVE_TODAY) {
      value = Math.min(1440, minutes(computer.totals.activeSeconds));
    } else {
      value = Math.min(1440, minutes(computer.totals.categorySeconds));
    }
    // A text feature receives `{ text }`, the others `{ state }`.
    states.push({ device_feature_external_id: id, [feature.isText ? 'text' : 'state']: value });
  }
  return states;
}
