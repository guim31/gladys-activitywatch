// -----------------------------------------------------------------------------
// Client of the REST API of one ActivityWatch server (aw-server-rust or the
// older aw-server in Python), under <server>/api/0. Read-only calls:
//   - GET  buckets/                     every bucket, with its host and the end
//                                       of its last event (`metadata.end`);
//   - GET  buckets/<id>/events?limit=1  the last event of a bucket (AFK status,
//                                       foreground window);
//   - GET  settings/classes             the categories of the web UI;
//   - POST query/                       today's totals, computed by the server.
// Authentication: none by default; `Authorization: Bearer <key>` when the
// server sets `[auth] api_key` (aw-server-rust 0.14+). The key never appears
// in an error message.
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';

const QUERY_TIMEOUT_MS = 30_000;

export const ERROR_KINDS = Object.freeze({
  AUTH: 'auth',
  NOT_ACTIVITYWATCH: 'not_activitywatch',
  SERVER: 'server',
  NETWORK: 'network',
});

export class ActivityWatchError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message for the logs (never the key)
   * @param {object} [details] status
   */
  constructor(kind, message, { status } = {}) {
    super(message);
    this.name = 'ActivityWatchError';
    this.kind = kind;
    this.status = status;
  }
}

// What a server answers about itself in an error body (aw-server-rust: `{ message }`).
function reason(body) {
  try {
    const message = JSON.parse(body)?.message;
    return typeof message === 'string' ? `: ${message.slice(0, 160)}` : '';
  } catch {
    return '';
  }
}

export class ActivityWatchClient {
  /**
   * @param {object} options
   * @param {string} options.url base URL of the server (config.servers[].url)
   * @param {string} [options.apiKey] optional Bearer key
   * @param {Function} [options.request] HTTP seam (src/aw/http.js)
   * @param {number} [options.timeoutMs]
   */
  constructor({ url, apiKey = '', request = httpRequest, timeoutMs = 10_000 }) {
    this.api = `${url}/api/0`;
    this.headers = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
    this.request = request;
    this.timeoutMs = timeoutMs;
  }

  async call(path, { method = 'GET', json, timeoutMs = this.timeoutMs } = {}) {
    let response;
    try {
      response = await this.request(`${this.api}${path}`, {
        method,
        json,
        headers: this.headers,
        timeoutMs,
      });
    } catch (err) {
      throw new ActivityWatchError(ERROR_KINDS.NETWORK, err.code ? `${err.code}` : err.message);
    }
    const { status, body } = response;
    if (status === 401 || status === 403) {
      throw new ActivityWatchError(ERROR_KINDS.AUTH, `API key refused (HTTP ${status})`, {
        status,
      });
    }
    if (status >= 500) {
      throw new ActivityWatchError(ERROR_KINDS.SERVER, `Server error (HTTP ${status})`, {
        status,
      });
    }
    if (status < 200 || status >= 300) {
      throw new ActivityWatchError(
        ERROR_KINDS.NOT_ACTIVITYWATCH,
        `Unexpected answer (HTTP ${status}${reason(body)})`,
        { status },
      );
    }
    try {
      return JSON.parse(body);
    } catch {
      throw new ActivityWatchError(ERROR_KINDS.NOT_ACTIVITYWATCH, 'The answer is not JSON', {
        status,
      });
    }
  }

  /** `{ "<bucket id>": { id, type, client, hostname, metadata: { start, end } } }`. */
  async buckets() {
    const json = await this.call('/buckets/');
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new ActivityWatchError(ERROR_KINDS.NOT_ACTIVITYWATCH, 'The bucket list is not a map');
    }
    return json;
  }

  /** The last event of a bucket, or null: `{ timestamp, duration, data }`. */
  async lastEvent(bucketId) {
    const json = await this.call(`/buckets/${encodeURIComponent(bucketId)}/events?limit=1`);
    return Array.isArray(json) ? (json[0] ?? null) : null;
  }

  /** The categories saved by the web UI (`null` when never saved). */
  classes() {
    return this.call('/settings/classes');
  }

  /**
   * Run a query (the language of the web UI) over `timeperiods`
   * (`start/end`, ISO 8601). One result per period.
   */
  async query(timeperiods, lines) {
    // A query reads a day (or a week) of events: time for a big database.
    const json = await this.call('/query/', {
      method: 'POST',
      json: { timeperiods, query: lines },
      timeoutMs: QUERY_TIMEOUT_MS,
    });
    if (!Array.isArray(json)) {
      throw new ActivityWatchError(ERROR_KINDS.NOT_ACTIVITYWATCH, 'The query answer is not a list');
    }
    return json;
  }
}
