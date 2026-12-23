// -----------------------------------------------------------------------------
// Texts produced by the container, in the four languages of Gladys (en, fr,
// de with "du", es with "usted"). A device integration does not receive the
// user's language: the configuration has a `language` field.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './aw/client.js';

export const LANGS = ['en', 'fr', 'de', 'es'];

/** The text in `language`, or the English one. */
export const pick = (text, language) => text?.[language] ?? text?.en ?? '';

/** A multi-language object built from one function. */
export const allLanguages = (build) =>
  Object.fromEntries(LANGS.map((language) => [language, build(language)]));

/**
 * What an action or a scene action throws on failure: Gladys shows the
 * multi-language message in red (what a handler resolves shows in green).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'The integration could not start: see its logs.',
  fr: "L'intégration n'a pas pu démarrer : voir ses journaux.",
  de: 'Die Integration konnte nicht starten: Sieh dir ihre Logs an.',
  es: 'La integración no ha podido arrancar: consulte sus registros.',
};

export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the address of your ActivityWatch server in the configuration.',
    fr: "Saisissez l'adresse de votre serveur ActivityWatch dans la configuration.",
    de: 'Gib die Adresse deines ActivityWatch-Servers in der Konfiguration ein.',
    es: 'Introduzca la dirección de su servidor ActivityWatch en la configuración.',
  },
  invalidHost: {
    en: 'An address is not valid (example: 192.168.1.30 or http://192.168.1.30:5600).',
    fr: "Une adresse n'est pas valide (exemple : 192.168.1.30 ou http://192.168.1.30:5600).",
    de: 'Eine Adresse ist ungültig (Beispiel: 192.168.1.30 oder http://192.168.1.30:5600).',
    es: 'Una dirección no es válida (ejemplo: 192.168.1.30 o http://192.168.1.30:5600).',
  },
};

// Why a server cannot be read (prefixed with its address).
export const ERROR_TEXT = {
  [ERROR_KINDS.AUTH]: {
    en: 'API key refused: copy the one of [auth] in the server configuration.',
    fr: "Clé d'API refusée : recopiez celle de [auth] dans la configuration du serveur.",
    de: 'API-Schlüssel abgelehnt: Kopiere den aus [auth] in der Serverkonfiguration.',
    es: 'Clave de API rechazada: copie la de [auth] en la configuración del servidor.',
  },
  [ERROR_KINDS.NOT_ACTIVITYWATCH]: {
    en: 'This address does not answer like ActivityWatch: check it.',
    fr: 'Cette adresse ne répond pas comme ActivityWatch : vérifiez-la.',
    de: 'Diese Adresse antwortet nicht wie ActivityWatch: Prüfe sie.',
    es: 'Esta dirección no responde como ActivityWatch: compruébela.',
  },
  [ERROR_KINDS.SERVER]: {
    en: 'The server answers with an error: try again later.',
    fr: 'Le serveur répond par une erreur : réessayez plus tard.',
    de: 'Der Server antwortet mit einem Fehler: Versuch es später erneut.',
    es: 'El servidor responde con un error: inténtelo más tarde.',
  },
  [ERROR_KINDS.NETWORK]: {
    en: 'No answer: is ActivityWatch listening on the network (address = "0.0.0.0")?',
    fr: 'Pas de réponse : ActivityWatch écoute-t-il sur le réseau (address = "0.0.0.0") ?',
    de: 'Keine Antwort: Lauscht ActivityWatch im Netzwerk (address = "0.0.0.0")?',
    es: 'Sin respuesta: ¿escucha ActivityWatch en la red (address = "0.0.0.0")?',
  },
};

/** A server error, with the address of the server. */
export const serverError = (host, kind) =>
  allLanguages((language) => `${host}: ${pick(ERROR_TEXT[kind], language)}`);

export const ACTION_TEXT = {
  noComputer: {
    en: 'No computer found: are the ActivityWatch watchers running?',
    fr: 'Aucun ordinateur trouvé : les watchers ActivityWatch tournent-ils ?',
    de: 'Kein Computer gefunden: Laufen die ActivityWatch-Watcher?',
    es: 'No se ha encontrado ningún ordenador: ¿están en marcha los watchers de ActivityWatch?',
  },
  unknownComputer: {
    en: 'This computer is not one of the integration: choose another one.',
    fr: "Cet ordinateur n'est pas de l'intégration : choisissez-en un autre.",
    de: 'Dieser Computer gehört nicht zur Integration: Wähle einen anderen.',
    es: 'Este ordenador no es de la integración: elija otro.',
  },
};

// Shown in a text feature when there is nothing to show (never an empty text).
export const NONE = { en: 'None', fr: 'Aucune', de: 'Keine', es: 'Ninguna' };

/** A duration, for a sentence or a tile: "1 h 05", "25 min", "0 min". */
export function formatDuration(totalSeconds) {
  const total = Math.max(0, Math.round(totalSeconds / 60));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  return `${hours} h ${String(rest).padStart(2, '0')}`;
}

export const REPORT_TEXT = {
  en: {
    computers: (host, list) => `${host}: ${list}.`,
    noComputer: (host) => `${host}: no computer yet (no watcher data).`,
    categoryMissing: (name) => ` Category "${name}" not found on the server.`,
    failed: (reason) => `Connection failed: ${reason}`,
  },
  fr: {
    computers: (host, list) => `${host} : ${list}.`,
    noComputer: (host) => `${host} : aucun ordinateur pour l'instant (pas de données de watcher).`,
    categoryMissing: (name) => ` Catégorie « ${name} » introuvable sur le serveur.`,
    failed: (reason) => `Échec de la connexion : ${reason}`,
  },
  de: {
    computers: (host, list) => `${host}: ${list}.`,
    noComputer: (host) => `${host}: noch kein Computer (keine Watcher-Daten).`,
    categoryMissing: (name) => ` Kategorie „${name}“ auf dem Server nicht gefunden.`,
    failed: (reason) => `Verbindung fehlgeschlagen: ${reason}`,
  },
  es: {
    computers: (host, list) => `${host}: ${list}.`,
    noComputer: (host) => `${host}: todavía ningún ordenador (sin datos de watcher).`,
    categoryMissing: (name) => ` Categoría «${name}» no encontrada en el servidor.`,
    failed: (reason) => `Error de conexión: ${reason}`,
  },
};

// One computer, as a short phrase (the action report and the scene sentence).
export const STATE_TEXT = {
  en: {
    active: (name, app) => (app ? `${name} in use (${app})` : `${name} in use`),
    away: (name) => `${name} idle`,
    off: (name) => `${name} off`,
    today: (time) => `${time} active today`,
    category: (name, time) => `${time} in ${name}`,
  },
  fr: {
    active: (name, app) => (app ? `${name} utilisé (${app})` : `${name} utilisé`),
    away: (name) => `${name} inactif`,
    off: (name) => `${name} éteint`,
    today: (time) => `${time} d'activité aujourd'hui`,
    category: (name, time) => `${time} en ${name}`,
  },
  de: {
    active: (name, app) => (app ? `${name} in Benutzung (${app})` : `${name} in Benutzung`),
    away: (name) => `${name} inaktiv`,
    off: (name) => `${name} aus`,
    today: (time) => `heute ${time} aktiv`,
    category: (name, time) => `${time} in ${name}`,
  },
  es: {
    active: (name, app) => (app ? `${name} en uso (${app})` : `${name} en uso`),
    away: (name) => `${name} inactivo`,
    off: (name) => `${name} apagado`,
    today: (time) => `${time} de actividad hoy`,
    category: (name, time) => `${time} en ${name}`,
  },
};
