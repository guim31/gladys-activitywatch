// -----------------------------------------------------------------------------
// Pure functions on the ActivityWatch answers: the computers of a server, the
// presence at the keyboard, the queries of today's totals and their results,
// the categories. No clock read here: `now` is always passed in.
//
// Buckets (one per watcher and computer, named after the watcher and the
// host by convention, `aw-watcher-afk_<host>`): we key them on their `type`
// and `hostname` fields, which every watcher sets, so that the Wayland or
// third-party watchers (awatcher, aw-watcher-window-wayland) count as well.
// -----------------------------------------------------------------------------

export const BUCKET_TYPES = Object.freeze({ AFK: 'afkstatus', WINDOW: 'currentwindow' });
export const AFK_STATUS = Object.freeze({ ACTIVE: 'not-afk', AWAY: 'afk' });

/** A valid IANA time zone, or UTC. */
export function resolveTimeZone(timeZone) {
  if (typeof timeZone === 'string' && timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      return timeZone;
    } catch {
      // Unknown zone: fall through.
    }
  }
  return 'UTC';
}

function parts(now, timeZone) {
  const values = {};
  for (const { type, value } of new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(now))) {
    values[type] = value;
  }
  return values;
}

/** The calendar date of `now` in `timeZone`, as YYYY-MM-DD. */
export function localDate(now, timeZone) {
  const { year, month, day } = parts(now, timeZone);
  return `${year}-${month}-${day}`;
}

/** YYYY-MM-DD plus `days` (calendar arithmetic, no time zone involved). */
export function addDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The offset of `timeZone` at the instant `at`, in milliseconds (wall clock minus UTC). */
function zoneOffset(at, timeZone) {
  const p = parts(at, timeZone);
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return wall - (at - (((at % 1000) + 1000) % 1000));
}

/** The instant of midnight starting `date` (YYYY-MM-DD) in `timeZone`, DST included. */
export function midnightOf(date, timeZone) {
  const [year, month, day] = date.split('-').map(Number);
  const wall = Date.UTC(year, month - 1, day);
  // Twice: the offset at the guess may differ from the one at midnight.
  const guess = wall - zoneOffset(wall, timeZone);
  return wall - zoneOffset(guess, timeZone);
}

/** The instant of the last local midnight. */
export const dayStart = (now, timeZone) => midnightOf(localDate(now, timeZone), timeZone);

/** Milliseconds until the next local midnight. */
export function msUntilNextDay(now, timeZone) {
  return Math.max(1000, midnightOf(addDays(localDate(now, timeZone), 1), timeZone) - now);
}

const iso = (ms) => new Date(ms).toISOString();

/** A day (YYYY-MM-DD) as a query time period (`start/end`, ISO 8601): 23 to 25 hours. */
const periodOf = (date, timeZone) =>
  `${iso(midnightOf(date, timeZone))}/${iso(midnightOf(addDays(date, 1), timeZone))}`;

/** Today, as a query time period. */
export const todayPeriod = (now, timeZone) => periodOf(localDate(now, timeZone), timeZone);

/** The last `days` days, today included, oldest first: `{ date, period }`. */
export function lastDays(now, timeZone, days = 7) {
  const today = localDate(now, timeZone);
  const list = [];
  for (let back = days - 1; back >= 0; back -= 1) {
    const date = addDays(today, -back);
    list.push({ date, period: periodOf(date, timeZone) });
  }
  return list;
}

export const minutes = (seconds) => Math.round((Number(seconds) || 0) / 60);

const time = (value) => {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

/** The host a bucket belongs to: its `hostname` field, else the end of its id. */
function hostOf(bucket, id) {
  const host = typeof bucket.hostname === 'string' ? bucket.hostname.trim() : '';
  if (host && host !== 'unknown') {
    return host;
  }
  const suffix = id.includes('_') ? id.slice(id.lastIndexOf('_') + 1) : '';
  return suffix || host;
}

/**
 * The computers a server knows: one per host with an AFK or a window bucket.
 * When a host has several buckets of a type (two watchers), the most recently
 * updated one wins.
 * @returns {Array<{ hostname: string, afk: string|null, window: string|null, afkEnd: number|null, windowEnd: number|null }>}
 */
export function computersOf(buckets) {
  const hosts = new Map();
  for (const [id, bucket] of Object.entries(buckets ?? {})) {
    if (!bucket || typeof bucket !== 'object') {
      continue;
    }
    const kind =
      bucket.type === BUCKET_TYPES.AFK
        ? 'afk'
        : bucket.type === BUCKET_TYPES.WINDOW
          ? 'window'
          : null;
    const hostname = kind ? hostOf(bucket, bucket.id ?? id) : '';
    if (!kind || !hostname) {
      continue;
    }
    const end = time(bucket.metadata?.end ?? bucket.last_updated);
    const computer = hosts.get(hostname) ?? {
      hostname,
      afk: null,
      window: null,
      afkEnd: null,
      windowEnd: null,
    };
    const endKey = `${kind}End`;
    if (computer[kind] === null || (end ?? 0) > (computer[endKey] ?? 0)) {
      computer[kind] = bucket.id ?? id;
      computer[endKey] = end;
    }
    hosts.set(hostname, computer);
  }
  return [...hosts.values()].sort((a, b) => a.hostname.localeCompare(b.hostname));
}

/** The end of an event (`timestamp` + `duration` seconds), or null. */
export function eventEnd(event) {
  const start = time(event?.timestamp);
  return start === null ? null : start + Math.max(0, Number(event.duration) || 0) * 1000;
}

/**
 * Presence at the keyboard from the last AFK event. Data older than `staleMs`
 * (the computer is off or asleep, the watcher stopped) counts as away.
 * @returns {{ active: boolean, stale: boolean, since: number|null }}
 */
export function presenceOf(event, now, staleMs) {
  const end = eventEnd(event);
  if (end === null || now - end > staleMs) {
    return { active: false, stale: true, since: end };
  }
  return {
    active: event.data?.status === AFK_STATUS.ACTIVE,
    stale: false,
    since: time(event.timestamp),
  };
}

/** The foreground window from the last window event, unless it is stale. */
export function windowOf(event, now, staleMs) {
  const end = eventEnd(event);
  if (end === null || now - end > staleMs) {
    return { app: '', title: '' };
  }
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  return { app: text(event.data?.app), title: text(event.data?.title) };
}

/**
 * The categories saved by the web UI, as the `categorize` rules of a query:
 * `[[["Work", "Programming"], { type, regex, ignore_case }], ...]`. `null`
 * when they were never saved on the server. A double-encoded payload (an old
 * migration bug of the web UI, ActivityWatch/activitywatch#1067) is decoded.
 */
export function parseClasses(json) {
  let value = json;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const rules = [];
  for (const entry of value) {
    const name = entry?.name;
    const rule = entry?.rule;
    if (
      !Array.isArray(name) ||
      name.length === 0 ||
      !name.every((part) => typeof part === 'string') ||
      !rule ||
      typeof rule.type !== 'string'
    ) {
      continue;
    }
    rules.push([name, rule]);
  }
  return rules;
}

const lower = (path) => path.map((part) => part.toLowerCase());

/** Whether `path` names a category (or the parent of one) of the rules. */
export function hasCategory(rules, path) {
  const wanted = lower(path);
  return (rules ?? []).some(([name]) => isUnder(lower(name), wanted));
}

const isUnder = (name, wanted) =>
  wanted.length > 0 && wanted.length <= name.length && wanted.every((part, i) => part === name[i]);

/**
 * The query of today's totals for one computer: the time at the keyboard
 * (AFK events "not-afk"), and, with categories, the active window time per
 * category (window events during active time, as the web UI counts them).
 */
export function totalsQuery(computer, rules) {
  const lines = [
    `afk = flood(query_bucket(${JSON.stringify(computer.afk)}));`,
    'active = filter_keyvals(afk, "status", ["not-afk"]);',
  ];
  if (rules && computer.window) {
    lines.push(
      `win = flood(query_bucket(${JSON.stringify(computer.window)}));`,
      'win = filter_period_intersect(win, active);',
      `win = categorize(win, ${JSON.stringify(rules)});`,
      'categories = merge_events_by_keys(win, ["$category"]);',
      'RETURN = {"active": sum_durations(active), "categories": categories};',
    );
  } else {
    lines.push('RETURN = {"active": sum_durations(active), "categories": []};');
  }
  return lines;
}

/** The query of the time at the keyboard alone (the daily chart). */
export function activeQuery(computer) {
  return [
    `afk = flood(query_bucket(${JSON.stringify(computer.afk)}));`,
    'RETURN = sum_durations(filter_keyvals(afk, "status", ["not-afk"]));',
  ];
}

const seconds = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

/**
 * Today's totals from a `totalsQuery` result: `{ activeSeconds, categorySeconds }`,
 * the second one summing the chosen category and its subcategories.
 */
export function parseTotals(result, category = []) {
  const value = Array.isArray(result) ? result[0] : null;
  const wanted = lower(category);
  let categorySeconds = 0;
  if (wanted.length > 0 && Array.isArray(value?.categories)) {
    for (const event of value.categories) {
      const name = event?.data?.$category;
      if (Array.isArray(name) && isUnder(lower(name.map(String)), wanted)) {
        categorySeconds += seconds(event.duration);
      }
    }
  }
  return { activeSeconds: seconds(value?.active), categorySeconds };
}

/** The seconds of an `activeQuery` result, one per period. */
export const parseActive = (result) => (Array.isArray(result) ? result.map(seconds) : []);
