// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// ActivityWatch usually runs one server per computer (port 5600): the `host`
// field takes one address or several, separated by commas or spaces.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

export const DEFAULT_PORT = 5600;
// Refresh intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['10', '30', '60'];
// More servers than this is a typo, not a home.
export const MAX_SERVERS = 10;

export const DEFAULT_CONFIG = {
  host: '',
  api_key: '',
  category: '',
  show_title: false,
  poll_interval: '30',
  language: 'fr',
};

/**
 * Parse one address typed by the user: a bare host or IP (`192.0.2.30`, the
 * port defaults to 5600), `host:port`, or the URL copied from the browser
 * (`http://192.0.2.30:5600/#/activity/...`). HTTP by default; a path prefix
 * is kept (reverse proxy under `/aw`), the API path is dropped.
 * @param {string} raw
 * @returns {{ url: string, host: string }|null}
 */
export function parseServer(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `http://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return null;
  }
  // Credentials in the address would end up in the logs.
  if (url.username || url.password) {
    return null;
  }
  // A bare address gets the ActivityWatch port; a URL with a scheme keeps its own.
  if (!hasScheme && !url.port) {
    url.port = String(DEFAULT_PORT);
  }
  const path = url.pathname.replace(/\/api(\/.*)?$/, '').replace(/\/+$/, '');
  return { url: `${url.origin}${path}`, host: url.host };
}

/**
 * Every server of the `host` field, without duplicates.
 * @returns {{ servers: Array<{ url: string, host: string }>, invalid: string[] }}
 */
export function parseServers(raw) {
  const servers = [];
  const invalid = [];
  const parts = typeof raw === 'string' ? raw.split(/[\s,;]+/).filter(Boolean) : [];
  for (const part of parts) {
    const server = parseServer(part);
    if (!server) {
      invalid.push(part);
    } else if (!servers.some((known) => known.url === server.url)) {
      servers.push(server);
    }
  }
  return { servers: servers.slice(0, MAX_SERVERS), invalid };
}

/**
 * The category typed by the user, as a path: "Work > Programming" →
 * ["Work", "Programming"] (the way the ActivityWatch web UI shows it).
 */
export function parseCategory(raw) {
  if (typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(/\s*>\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 10);
}

const bool = (value) => value === true || value === 'true';

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const typed = typeof source.host === 'string' ? source.host.trim() : '';
  const { servers, invalid } = parseServers(typed);
  const poll = String(source.poll_interval ?? '');
  return {
    servers,
    invalid,
    hostTyped: typed !== '',
    // The key is kept as typed, minus the blanks a copy and paste adds around it.
    apiKey: typeof source.api_key === 'string' ? source.api_key.trim() : '',
    category: parseCategory(source.category),
    showTitle: bool(source.show_title),
    pollIntervalMs:
      Number(POLL_INTERVALS.includes(poll) ? poll : DEFAULT_CONFIG.poll_interval) * 1000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
