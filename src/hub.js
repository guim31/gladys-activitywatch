// -----------------------------------------------------------------------------
// The ActivityWatch hub: reads every configured server on a timer of the
// container, publishes one device per computer, fires the scene events
// (back at the computer, away from it) and serves the widget and the scene
// action.
//
// Gladys never polls the devices (should_poll: false): the scene events must
// fire even when no device was added, and a 5.2.0 core never polls a device
// created without polling (GladysAssistant/Gladys#3198). Each reading costs
// one request per server, one per watcher bucket of a computer in use, and a
// query of today's totals per computer once a minute at most.
//
// An ActivityWatch server usually runs on the computer it watches: a server
// that stops answering after it answered once is a computer turned off, not
// an error. Its computers turn away, with no recent data.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { ActivityWatchClient, ActivityWatchError, ERROR_KINDS } from './aw/client.js';
import {
  computersOf,
  hasCategory,
  activeQuery,
  lastDays,
  localDate,
  minutes,
  msUntilNextDay,
  parseActive,
  parseClasses,
  parseTotals,
  presenceOf,
  resolveTimeZone,
  todayPeriod,
  totalsQuery,
  windowOf,
} from './aw/model.js';
import { buildComputer, computerIds, computerStates } from './devices.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  INIT_FAILED,
  REPORT_TEXT,
  STATE_TEXT,
  allLanguages,
  formatDuration,
  pick,
  serverError,
} from './texts.js';

const logger = createLogger({ name: 'activitywatch-hub' });

export const WIDGET_KEY = 'computers';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ACTIVE: 'computer_active',
  AWAY: 'computer_away',
});

const MINUTE_MS = 60_000;

export const HUB_TIMINGS = {
  // Watcher data older than this: the computer is off or asleep. The AFK
  // watcher writes every 5 seconds, the window watcher every second.
  staleMs: 3 * MINUTE_MS,
  // A server silent this long is a computer off (one missed answer is not).
  offAfterMs: 20_000,
  // A query that failed is tried again this long after.
  retryQueryMs: 5 * MINUTE_MS,
  // Today's totals are queried this often at most (the query reads the day).
  totalsMs: MINUTE_MS,
  // The daily chart (7 days) is queried this often at most.
  weekMs: 15 * MINUTE_MS,
  // The categories of the web UI are read again this often.
  classesMs: 10 * MINUTE_MS,
  // Read this long after midnight, so that "today" starts again at zero on time.
  wakeSlackMs: 5_000,
  // Re-send unchanged values this often: Gladys shows "no recent value" after 48 h.
  heartbeatMs: 12 * 60 * MINUTE_MS,
};

// Configuration problems: they do not fix themselves, the user has to act.
const CONFIG_ERRORS = new Set([ERROR_KINDS.AUTH, ERROR_KINDS.NOT_ACTIVITYWATCH]);

const zeroTotals = (day) => ({ day, activeSeconds: 0, categorySeconds: 0 });

/** Lexicographic comparison of two arrays of numbers. */
const compareRanks = (a, b) => {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return 0;
};

export class ActivityWatchHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {Function} [options.request] HTTP seam (src/aw/http.js)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   * @param {string} [options.timeZone] defaults to TZ, set by the Gladys supervisor
   */
  constructor({ gladys, store, request, timers = true, timings, now, timeZone }) {
    this.gladys = gladys;
    this.store = store;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.timeZone = resolveTimeZone(timeZone ?? process.env.TZ);
    this.config = null;
    /** One entry per configured server, by URL. */
    this.servers = new Map();
    /** One entry per computer, by host name. */
    this.computers = new Map();
    this.saved = { servers: {}, presence: {} };
    this.savedSignature = null;
    this.connection = null;
    this.devicesSignature = null;
    this.widgetSignature = null;
    this.transports = new Map();
    this.timer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (connected, lost, back). A problem that
  // repeats is logged once, then at debug until it clears.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  get language() {
    return this.config?.language ?? 'en';
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.saved = {
      servers: saved?.servers && typeof saved.servers === 'object' ? saved.servers : {},
      presence: saved?.presence && typeof saved.presence === 'object' ? saved.presence : {},
    };
    this.savedSignature = JSON.stringify(this.saved);
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    this.connection = null;
    this.devicesSignature = null;
    this.transports.clear();
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    const sameAccess = previous && previous.apiKey === config.apiKey;
    const next = new Map();
    for (const server of config.servers) {
      const old = this.servers.get(server.url);
      if (old && sameAccess) {
        next.set(server.url, old);
        continue;
      }
      const entry = this.newServer(server);
      // Another key: the computers known stay shown until the next reading.
      if (old) {
        entry.cache = old.cache;
        entry.seenAt = old.seenAt;
      }
      next.set(server.url, entry);
    }
    for (const [url, entry] of this.servers) {
      if (!next.has(url)) {
        this.warned.delete(`read:${url}`);
        entry.removed = true;
      }
    }
    this.servers = next;
    // The servers that are gone leave with their computers, here and under /data.
    for (const url of Object.keys(this.saved.servers)) {
      if (!next.has(url)) {
        delete this.saved.servers[url];
      }
    }
    this.merge([...next.values()]);
    if (
      !previous ||
      previous.category.join('>') !== config.category.join('>') ||
      previous.showTitle !== config.showTitle
    ) {
      // Another category: today's totals and the categories are read again.
      for (const entry of this.servers.values()) {
        entry.classesAt = 0;
        for (const computer of entry.cache.values()) {
          computer.totalsAt = 0;
        }
      }
    }
    // A new language or new options: the devices and their texts are published again.
    this.devicesSignature = null;
    this.gladys.forgetPublishedStates?.();
    await this.poll();
  }

  newServer(server) {
    return {
      server,
      client: new ActivityWatchClient({
        url: server.url,
        apiKey: this.config.apiKey,
        request: this.request,
      }),
      error: null,
      downSince: null,
      answered: false,
      connectedLogged: false,
      rules: null,
      classesAt: 0,
      removed: false,
      /** The computers of this server, by host name (its last reading). */
      cache: new Map(),
      /** When the server last answered. */
      seenAt: null,
    };
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.polling?.catch(() => {});
    await this.store.flush();
  }

  schedule(delay) {
    clearTimeout(this.timer);
    if (!this.timersEnabled || this.stopped || this.servers.size === 0) {
      return;
    }
    this.timer = setTimeout(() => {
      this.poll().catch((err) => this.problem('poll', `Reading failed: ${err.message}`, 'error'));
    }, delay);
  }

  /** The interval, shortened to just after midnight. */
  nextDelay() {
    const midnight = msUntilNextDay(this.now(), this.timeZone) + this.timings.wakeSlackMs;
    return Math.min(this.config.pollIntervalMs, midnight);
  }

  // --- Reading ---------------------------------------------------------------

  /** One reading at a time: a call during a reading waits for it, then reads. */
  poll() {
    const run = async () => {
      try {
        await this.read();
      } finally {
        this.schedule(this.nextDelay());
      }
    };
    this.polling = (this.polling ?? Promise.resolve()).catch(() => {}).then(run);
    return this.polling;
  }

  async read() {
    const now = this.now();
    const today = localDate(now, this.timeZone);
    const entries = [...this.servers.values()];
    await Promise.all(entries.map((entry) => this.readServer(entry, now)));
    if (entries.some((entry) => entry.removed || this.servers.get(entry.server.url) !== entry)) {
      return; // The configuration changed during the reading: the next one counts.
    }
    this.merge(entries);
    for (const computer of this.computers.values()) {
      if (computer.totals.day !== today) {
        // Midnight passed and the totals could not be read yet: today starts at zero.
        computer.totals = zeroTotals(today);
      }
    }
    await this.publishDevices();
    await this.publishStates();
    await this.fireEvents(now);
    // Right after the events: a restart must not announce them again.
    this.saveState();
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.refreshWidget();
  }

  /**
   * One view per computer from the readings of every server. The same host
   * seen by two servers: the one with recent data wins, then the most recent
   * AFK data, then the first server of the configuration. Never the order in
   * which the answers arrived.
   */
  merge(entries) {
    const merged = new Map();
    entries.forEach((entry, order) => {
      for (const computer of entry.cache.values()) {
        const rank = [computer.presence.stale ? 0 : 1, computer.seenAt ?? 0, -order];
        const best = merged.get(computer.hostname);
        if (!best || compareRanks(rank, best.rank) > 0) {
          merged.set(computer.hostname, { computer, rank });
        }
      }
    });
    this.computers = new Map(
      [...merged.entries()].map(([hostname, { computer }]) => [hostname, computer]),
    );
    // A computer no server reports any more (buckets deleted, server removed
    // from the configuration) is not news when it comes back.
    const known = new Set(Object.values(this.saved.servers).flat());
    for (const hostname of Object.keys(this.saved.presence)) {
      if (!known.has(hostname)) {
        delete this.saved.presence[hostname];
      }
    }
  }

  async readServer(entry, now) {
    const { client, server } = entry;
    let buckets;
    try {
      buckets = await client.buckets();
    } catch (err) {
      if (!entry.removed) {
        this.failed(entry, err, now);
      }
      return;
    }
    const found = computersOf(buckets);
    if (this.config.category.length > 0 && now - entry.classesAt >= this.timings.classesMs) {
      entry.rules = await this.readClasses(entry);
      entry.classesAt = now;
    }
    // The computers of a server in parallel: a slow query of one never delays another.
    const read = await Promise.all(found.map((raw) => this.readComputer(entry, raw, now)));
    const cache = new Map(read.map((computer) => [computer.hostname, computer]));
    // Computers gone from the server (buckets deleted) leave with them.
    entry.cache = cache;
    entry.seenAt = now;
    this.saved.servers[server.url] = found.map((computer) => computer.hostname);
    this.recovered(entry, now, found.length);
  }

  /** The categories of the server, or null when it has none (never saved, older server). */
  async readClasses(entry) {
    try {
      const rules = parseClasses(await entry.client.classes());
      this.resolved(`classes:${entry.server.url}`);
      return rules;
    } catch (err) {
      if (!(err instanceof ActivityWatchError && err.kind === ERROR_KINDS.NOT_ACTIVITYWATCH)) {
        this.problem(
          `classes:${entry.server.url}`,
          `${entry.server.host}: categories: ${err.message}`,
        );
      }
      // An aw-server without the settings endpoint, or a passing failure: the last ones known.
      return entry.rules;
    }
  }

  /**
   * One request of a computer: a failure keeps what was known (logged once),
   * and never turns the whole server off.
   */
  async attempt(entry, what, run, fallback) {
    try {
      const value = await run();
      this.resolved(`${what}:${entry.server.url}`);
      return value;
    } catch (err) {
      this.problem(`${what}:${entry.server.url}`, `${entry.server.host}: ${what}: ${err.message}`);
      return fallback;
    }
  }

  async readComputer(entry, raw, now) {
    const { client } = entry;
    const { staleMs } = this.timings;
    const previous = entry.cache.get(raw.hostname);
    const today = localDate(now, this.timeZone);
    // A watcher whose bucket has no recent data is not asked for its last event
    // (a server that does not tell the end of its buckets always is).
    const fresh = (end) => end === null || now - end <= staleMs;
    const failed = Symbol('failed');
    const afkEvent =
      raw.afk && fresh(raw.afkEnd)
        ? await this.attempt(entry, 'afk', () => client.lastEvent(raw.afk), failed)
        : null;
    const windowEvent =
      raw.window && fresh(raw.windowEnd)
        ? await this.attempt(entry, 'window', () => client.lastEvent(raw.window), failed)
        : null;
    let presence;
    let afkFailedSince = null;
    if (afkEvent === failed) {
      afkFailedSince = previous?.afkFailedSince ?? now;
      // The last presence for a while, then away; unknown at a first reading (no event).
      presence =
        previous && now - afkFailedSince < staleMs
          ? previous.presence
          : { active: false, stale: true, since: raw.afkEnd, unknown: !previous };
    } else {
      presence = afkEvent
        ? presenceOf(afkEvent, now, staleMs)
        : { active: false, stale: true, since: raw.afkEnd };
    }
    const computer = {
      hostname: raw.hostname,
      serverUrl: entry.server.url,
      seenAt: raw.afkEnd,
      presence,
      afkFailedSince,
      window:
        windowEvent === failed
          ? (previous?.window ?? { app: '', title: '' })
          : windowOf(windowEvent, now, staleMs),
      totals: previous?.totals ?? zeroTotals(''),
      totalsAt: previous?.totalsAt ?? 0,
      week: previous?.week ?? null,
      weekAt: previous?.weekAt ?? 0,
      // A failed query is tried again after `retryQueryMs`, not at every reading.
      totalsFailedAt: previous?.totalsFailedAt ?? null,
      weekFailedAt: previous?.weekFailedAt ?? null,
      categoryFound: previous?.categoryFound ?? null,
    };
    if (!raw.afk) {
      computer.totals = zeroTotals(today);
      return computer;
    }
    const changed =
      !previous || previous.presence.active !== presence.active || previous.totals.day !== today;
    // A computer off does not count more time: its totals are read once a day.
    const backingOff = (failedAt) =>
      failedAt !== null && now - failedAt < this.timings.retryQueryMs;
    const due = presence.stale
      ? computer.totals.day !== today || computer.totalsAt === 0
      : changed || now - computer.totalsAt >= this.timings.totalsMs;
    if (due && !backingOff(computer.totalsFailedAt)) {
      const rules = this.config.category.length > 0 ? entry.rules : null;
      const result = await this.attempt(
        entry,
        'totals',
        () =>
          client.query(
            [todayPeriod(now, this.timeZone)],
            totalsQuery(raw, rules?.length ? rules : null),
          ),
        null,
      );
      computer.totalsFailedAt = result ? null : now;
      if (result) {
        computer.totals = { day: today, ...parseTotals(result, this.config.category) };
        computer.totalsAt = now;
        computer.categoryFound =
          this.config.category.length > 0 ? hasCategory(rules, this.config.category) : null;
      }
    }
    if (
      (computer.week?.at(-1)?.date !== today || now - computer.weekAt >= this.timings.weekMs) &&
      !backingOff(computer.weekFailedAt)
    ) {
      const days = lastDays(now, this.timeZone);
      const result = await this.attempt(
        entry,
        'week',
        () =>
          client.query(
            days.map((day) => day.period),
            activeQuery(raw),
          ),
        null,
      );
      computer.weekFailedAt = result ? null : now;
      if (result) {
        const seconds = parseActive(result);
        computer.week = days.map((day, index) => ({
          date: day.date,
          seconds: seconds[index] ?? 0,
        }));
        computer.weekAt = now;
      }
    }
    return computer;
  }

  recovered(entry, now, count) {
    if (entry.downSince !== null && entry.answered) {
      const lasted = Math.round((now - entry.downSince) / MINUTE_MS);
      this.resolved(
        `read:${entry.server.url}`,
        `${entry.server.host} answers again after ${lasted} min`,
      );
    } else {
      this.warned.delete(`read:${entry.server.url}`);
    }
    if (!entry.connectedLogged) {
      entry.connectedLogged = true;
      logger.info(`Connected to ${entry.server.host}: ${count} computer(s)`);
    }
    entry.answered = true;
    entry.error = null;
    entry.downSince = null;
  }

  failed(entry, err, now) {
    const kind = err instanceof ActivityWatchError ? err.kind : ERROR_KINDS.NETWORK;
    entry.error = { kind, message: err.message };
    entry.downSince ??= now;
    // A server that answered before and stops: its computer is probably off.
    const level = entry.answered && kind === ERROR_KINDS.NETWORK ? 'info' : 'warn';
    const detail = level === 'info' ? ' (computer off?)' : '';
    this.problem(
      `read:${entry.server.url}`,
      `${entry.server.host}: ${err.message}${detail}`,
      level,
    );
    // A server that does not answer is a computer off, after one missed answer
    // (a timeout). Another error (refused key, proxy error) keeps the last state
    // while the data is recent; past that, the computers are away too.
    const grace = kind === ERROR_KINDS.NETWORK ? this.timings.offAfterMs : this.timings.staleMs;
    if (entry.cache.size > 0 && now - entry.downSince < grace) {
      return;
    }
    const today = localDate(now, this.timeZone);
    // Its computers (last reading, or the file under /data after a restart) turn away.
    const known = new Set([...entry.cache.keys(), ...(this.saved.servers[entry.server.url] ?? [])]);
    const cache = new Map();
    for (const hostname of known) {
      const previous = entry.cache.get(hostname);
      // Off since the last answer of the server (or since its data stopped).
      const since = previous?.presence.stale
        ? previous.presence.since
        : (entry.seenAt ?? previous?.seenAt ?? now);
      cache.set(hostname, {
        ...previous,
        hostname,
        serverUrl: entry.server.url,
        seenAt: previous?.seenAt ?? null,
        presence: { active: false, stale: true, since },
        window: { app: '', title: '' },
        totals: previous?.totals?.day === today ? previous.totals : zeroTotals(today),
        totalsAt: previous?.totalsAt ?? 0,
        week: previous?.week ?? null,
        weekAt: previous?.weekAt ?? 0,
        categoryFound: previous?.categoryFound ?? null,
      });
    }
    entry.cache = cache;
  }

  isDown(computer) {
    return Boolean(this.servers.get(computer.serverUrl)?.error);
  }

  // --- Publishing to Gladys --------------------------------------------------

  /** The computers, sorted by host name. */
  list() {
    return [...this.computers.values()].sort((a, b) => a.hostname.localeCompare(b.hostname));
  }

  devices() {
    return this.list().map((computer) =>
      buildComputer(this.gladys, computer.hostname, this.config),
    );
  }

  async publishDevices() {
    const devices = this.devices();
    const signature = JSON.stringify(devices);
    if (signature === this.devicesSignature) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.devicesSignature = signature;
      this.resolved('devices');
    } catch (err) {
      this.problem('devices', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab. */
  async rediscover() {
    this.devicesSignature = null;
    await this.poll();
  }

  /** The user added a device: the states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    this.gladys.forgetPublishedStates?.(device?.external_id);
    await this.publishStates();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** A device renamed or deleted: the widget shows the names given in Gladys. */
  onDeviceChanged() {
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  async publishStates() {
    const states = this.list().flatMap((computer) =>
      computerStates(this.gladys, computer, this.config),
    );
    if (states.length === 0) {
      return;
    }
    try {
      // Only the changes, and every value again after `heartbeatMs`.
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.resolved('states');
    } catch (err) {
      this.problem('states', `States refused: ${err.message}`);
    }
  }

  async publishTransports() {
    const changed = [];
    for (const computer of this.list()) {
      const externalId = computerIds(this.gladys, computer.hostname).device;
      // A computer off or a server that does not answer: unreachable.
      const transport =
        computer.presence.stale || this.isDown(computer)
          ? DEVICE_TRANSPORTS.UNREACHABLE
          : DEVICE_TRANSPORTS.LOCAL;
      if (this.transports.get(externalId) !== transport) {
        changed.push({ external_id: externalId, transport });
      }
    }
    if (changed.length === 0) {
      return;
    }
    try {
      await this.gladys.publishTransports(changed);
      for (const { external_id: id, transport } of changed) {
        this.transports.set(id, transport);
      }
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  connectionStatus() {
    if (!this.config) {
      return { connected: false, message: INIT_FAILED };
    }
    if (!this.config.hostTyped) {
      return { connected: false, message: CONNECTION_TEXT.noHost };
    }
    if (this.config.invalid.length > 0 || this.config.servers.length === 0) {
      return { connected: false, message: CONNECTION_TEXT.invalidHost };
    }
    for (const entry of this.servers.values()) {
      const { error } = entry;
      if (!error) {
        continue;
      }
      // A server off since it last answered (or known from /data) is a computer off.
      const known = entry.answered || (this.saved.servers[entry.server.url] ?? []).length > 0;
      if (CONFIG_ERRORS.has(error.kind) || !known) {
        return { connected: false, message: serverError(entry.server.host, error.kind) };
      }
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      // The message is the { en, fr, de, es } object: the core translates it.
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidget() {
    const signature = JSON.stringify([
      this.list().map((computer) => [
        computer.hostname,
        computer.presence.active,
        computer.presence.stale,
        computer.window.app,
        minutes(computer.totals.activeSeconds),
        minutes(computer.totals.categorySeconds),
        computer.week,
      ]),
      [...this.servers.values()].map((entry) => entry.error?.kind ?? null),
    ]);
    if (signature !== this.widgetSignature) {
      this.widgetSignature = signature;
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  saveState() {
    const signature = JSON.stringify(this.saved);
    if (signature !== this.savedSignature) {
      this.savedSignature = signature;
      this.store.save(structuredClone(this.saved));
    }
  }

  // --- Scene events ----------------------------------------------------------

  /** The name given in Gladys to a computer, else its host name. */
  nameOf(hostname) {
    const externalId = computerIds(this.gladys, hostname).device;
    const device = (this.gladys.devices ?? []).find((item) => item.external_id === externalId);
    return (device?.name || hostname).slice(0, 100);
  }

  /**
   * Compare each computer with its last known presence (persisted under
   * /data, so a restart neither repeats nor loses an event): back in use,
   * away (no input for a while, or turned off). An event Gladys refuses is
   * tried again at the next reading.
   */
  async fireEvents(now) {
    const presence = this.saved.presence;
    for (const computer of this.list()) {
      const { hostname } = computer;
      const { active, since, unknown } = computer.presence;
      if (unknown) {
        continue; // Not read yet: neither news nor a reference.
      }
      const saved = presence[hostname];
      if (!saved || typeof saved.active !== 'boolean') {
        // First reading of this computer: what is already there is not news.
        presence[hostname] = { active, since: since ?? now };
        continue;
      }
      if (saved.active === active) {
        continue;
      }
      // When the state changed: the start of the AFK watcher event, else now.
      const at = since !== null && since <= now ? since : now;
      const elapsed = Math.max(0, minutes((at - (saved.since ?? at)) / 1000));
      const externalId = computerIds(this.gladys, hostname).device;
      const base = { computer: externalId, computer_name: this.nameOf(hostname) };
      const data = active
        ? { ...base, away_minutes: elapsed, app: computer.window.app }
        : {
            ...base,
            active_minutes: elapsed,
            active_minutes_today: minutes(computer.totals.activeSeconds),
            turned_off: computer.presence.stale,
          };
      if (await this.fire(active ? TRIGGERS.ACTIVE : TRIGGERS.AWAY, data)) {
        presence[hostname] = { active, since: at };
      }
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
      return true;
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
      return false;
    }
  }

  // --- Commands --------------------------------------------------------------

  /** The host name behind a device external id, or null. */
  hostnameOf(externalId) {
    for (const computer of this.computers.values()) {
      if (computerIds(this.gladys, computer.hostname).device === externalId) {
        return computer.hostname;
      }
    }
    return null;
  }

  /** One computer, in a few words: "desk-pc in use (firefox)", "laptop off". */
  stateOf(computer, language = this.language) {
    const texts = STATE_TEXT[language] ?? STATE_TEXT.en;
    const name = this.nameOf(computer.hostname);
    if (computer.presence.active) {
      return texts.active(name, computer.window.app);
    }
    return computer.presence.stale ? texts.off(name) : texts.away(name);
  }

  /** One computer as a phrase: "desk-pc in use (firefox), 2 h 10 active today". */
  describe(computer, language = this.language) {
    const texts = STATE_TEXT[language] ?? STATE_TEXT.en;
    const parts = [
      this.stateOf(computer, language),
      texts.today(formatDuration(computer.totals.activeSeconds)),
    ];
    if (this.config.category.length > 0) {
      parts.push(
        texts.category(
          this.config.category.join(' > '),
          formatDuration(computer.totals.categorySeconds),
        ),
      );
    }
    return parts.join(', ');
  }

  /**
   * The "Read the computer activity" scene action: one computer, or all of
   * them (any in use, the times added up). Read now first.
   */
  async activity(externalId) {
    if (!this.config) {
      throw new ActionFailure(INIT_FAILED);
    }
    await this.poll();
    let computers = this.list();
    if (externalId) {
      const hostname = this.hostnameOf(externalId);
      if (!hostname) {
        throw new ActionFailure(ACTION_TEXT.unknownComputer);
      }
      computers = [this.computers.get(hostname)];
    }
    if (computers.length === 0) {
      const status = this.connectionStatus();
      throw new ActionFailure(status.connected ? ACTION_TEXT.noComputer : status.message);
    }
    const active = computers.filter((computer) => computer.presence.active);
    const text = computers.map((computer) => this.describe(computer)).join('. ');
    const sum = (key) => computers.reduce((total, computer) => total + computer.totals[key], 0);
    return {
      text: `${text}.`.slice(0, 1000),
      active: active.length > 0,
      app: active[0]?.window.app ?? '',
      active_minutes_today: minutes(sum('activeSeconds')),
      category_minutes_today: minutes(sum('categorySeconds')),
    };
  }

  /** The "Test the connection" action: read now, report each server. */
  async testConnection() {
    if (!this.config) {
      throw new ActionFailure(INIT_FAILED);
    }
    await this.poll();
    const status = this.connectionStatus();
    if (!status.connected) {
      throw new ActionFailure(
        allLanguages((language) => REPORT_TEXT[language].failed(pick(status.message, language))),
      );
    }
    return allLanguages((language) => {
      const texts = REPORT_TEXT[language];
      const lines = [];
      for (const entry of this.servers.values()) {
        const computers = this.list().filter((c) => c.serverUrl === entry.server.url);
        if (entry.error) {
          lines.push(pick(serverError(entry.server.host, entry.error.kind), language));
        } else if (computers.length === 0) {
          lines.push(texts.noComputer(entry.server.host));
        } else {
          const list = computers.map((computer) => this.stateOf(computer, language)).join(', ');
          lines.push(texts.computers(entry.server.host, list));
        }
      }
      const missing = this.list().some((computer) => computer.categoryFound === false);
      if (missing) {
        lines.push(texts.categoryMissing(this.config.category.join(' > ')).trim());
      }
      return lines.join(' ').slice(0, 1000);
    });
  }
}
