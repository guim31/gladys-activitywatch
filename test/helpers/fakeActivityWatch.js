// -----------------------------------------------------------------------------
// An in-memory ActivityWatch server on a fake network, answering with the real
// answers recorded from aw-server-rust 0.14.5 in Docker (test/fixtures/
// activitywatch/, captured on 23/12/2026 after writing watcher events):
// `desk-pc` in use since 15:40 UTC (firefox), `laptop` silent since 09:30 UTC.
// The query results are the recorded ones; tests change them with `totals()`.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/activitywatch/${name}`, import.meta.url), 'utf8'));

export const BUCKETS = fixture('buckets.json');
export const AFK_EVENTS = fixture('afk-events.json');
export const WINDOW_EVENTS = fixture('window-events.json');
export const CLASSES = fixture('classes.json');
export const QUERY_TOTALS = fixture('query-totals.json');
export const QUERY_WEEK = fixture('query-week.json');

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const json = (status, body) => ({ status, headers: {}, body: JSON.stringify(body) });

export class FakeActivityWatch {
  constructor({ apiKey = null } = {}) {
    this.apiKey = apiKey;
    this.online = true;
    /** Forced answer: `{ status, body, headers }`. */
    this.answer = null;
    this.requests = [];
    this.buckets = structuredClone(BUCKETS);
    this.classes = structuredClone(CLASSES);
    this.events = {
      'aw-watcher-afk_desk-pc': structuredClone(AFK_EVENTS[0]),
      'aw-watcher-window_desk-pc': structuredClone(WINDOW_EVENTS[0]),
      'aw-watcher-afk_laptop': {
        id: 1,
        timestamp: '2026-12-23T08:00:00Z',
        duration: 5400,
        data: { status: 'not-afk' },
      },
      'aw-watcher-window_laptop': {
        id: 2,
        timestamp: '2026-12-23T08:00:00Z',
        duration: 5400,
        data: { app: 'vlc', title: 'holidays.mkv - VLC media player' },
      },
    };
    /** Query results by host: `{ active, categories }` and the 7 days. */
    this.results = {
      'desk-pc': { totals: structuredClone(QUERY_TOTALS[0]), week: structuredClone(QUERY_WEEK) },
      laptop: { totals: { active: 5400, categories: [] }, week: [0, 0, 0, 0, 0, 0, 5400] },
    };
  }

  /** The watchers of `host` write `data` at `now` (a new event when the data changes or after a gap). */
  write(host, kind, data, now) {
    const id = `aw-watcher-${kind}_${host}`;
    const last = this.events[id];
    // As the server merges heartbeats: same data, within the pulse time.
    const end = last ? Date.parse(last.timestamp) + last.duration * 1000 : 0;
    const same = last && JSON.stringify(last.data) === JSON.stringify(data) && now - end <= 10_000;
    if (same) {
      last.duration = (now - Date.parse(last.timestamp)) / 1000;
    } else {
      this.events[id] = { id: (last?.id ?? 0) + 1, timestamp: iso(now), duration: 0, data };
    }
    this.buckets[id].metadata.end = iso(now);
  }

  /** The AFK watcher says active or away; the window watcher keeps writing. */
  presence(host, active, now) {
    this.write(host, 'afk', { status: active ? 'not-afk' : 'afk' }, now);
    const window = this.events[`aw-watcher-window_${host}`];
    this.write(host, 'window', window.data, now);
  }

  window(host, app, title, now) {
    this.write(host, 'window', { app, title }, now);
  }

  /** Today's totals of a host, in seconds; `categories` as `[["Work"], seconds]` pairs. */
  totals(host, active, categories = []) {
    this.results[host].totals = {
      active,
      categories: categories.map(([name, duration]) => ({
        id: null,
        timestamp: '2026-12-23T07:30:00Z',
        duration,
        data: { $category: name },
      })),
    };
  }

  /** A new computer, with its two buckets. */
  addComputer(host, now) {
    for (const [kind, type] of [
      ['afk', 'afkstatus'],
      ['window', 'currentwindow'],
    ]) {
      const id = `aw-watcher-${kind}_${host}`;
      this.buckets[id] = {
        id,
        type,
        client: `aw-watcher-${kind}`,
        hostname: host,
        created: iso(now),
        data: {},
        metadata: { start: iso(now), end: iso(now) },
        events: null,
        last_updated: null,
      };
    }
    this.events[`aw-watcher-afk_${host}`] = {
      id: 1,
      timestamp: iso(now),
      duration: 0,
      data: { status: 'not-afk' },
    };
    this.events[`aw-watcher-window_${host}`] = {
      id: 1,
      timestamp: iso(now),
      duration: 0,
      data: { app: 'Terminal', title: 'bash' },
    };
    this.results[host] = { totals: { active: 0, categories: [] }, week: [0, 0, 0, 0, 0, 0, 0] };
  }

  handle(url, options = {}) {
    const target = new URL(url);
    const body = options.json;
    this.requests.push({ method: options.method ?? 'GET', path: target.pathname, body, options });
    if (this.answer) {
      return { headers: {}, body: '', ...this.answer };
    }
    const path = target.pathname.replace(/^\/api\/0/, '');
    if (path === target.pathname) {
      return json(404, { message: 'Not found' });
    }
    if (path === '/info') {
      return json(200, { hostname: 'desk-pc', version: 'v0.14.5 (rust)', testing: false });
    }
    if (this.apiKey && options.headers?.authorization !== `Bearer ${this.apiKey}`) {
      return json(401, {
        message: "Missing or invalid API key. Set 'Authorization: Bearer <key>' header.",
      });
    }
    if (path === '/buckets/') {
      return json(200, this.buckets);
    }
    const events = path.match(/^\/buckets\/([^/]+)\/events$/);
    if (events) {
      const event = this.events[decodeURIComponent(events[1])];
      return json(200, event ? [event] : []);
    }
    if (path === '/settings/classes') {
      return json(200, this.classes);
    }
    if (path === '/query/' && options.method === 'POST') {
      const text = body.query.join('\n');
      const host = Object.keys(this.results).find((name) =>
        text.includes(`"aw-watcher-afk_${name}"`),
      );
      if (!host) {
        return json(400, { message: 'BucketNotFound' });
      }
      const { totals, week } = this.results[host];
      if (body.timeperiods.length > 1) {
        return json(200, week.slice(-body.timeperiods.length));
      }
      return json(200, [
        text.includes('categorize(') ? totals : { active: totals.active, categories: [] },
      ]);
    }
    return json(404, { message: 'Not found' });
  }
}

/** A fake network: each base URL is served by one fake server. */
export function createNetwork(servers) {
  return {
    async request(url, options) {
      for (const [base, server] of Object.entries(servers)) {
        if (url.startsWith(`${base}/`)) {
          if (!server.online) {
            const error = new Error('connect ECONNREFUSED');
            error.code = 'ECONNREFUSED';
            throw error;
          }
          return server.handle(url, options);
        }
      }
      const error = new Error('getaddrinfo ENOTFOUND');
      error.code = 'ENOTFOUND';
      throw error;
    },
  };
}
