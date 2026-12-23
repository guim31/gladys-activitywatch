// -----------------------------------------------------------------------------
// The pure functions on real answers of aw-server-rust 0.14.5: the computers of
// a server, the presence, the day periods, today's totals and the categories.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computersOf,
  hasCategory,
  lastDays,
  parseClasses,
  parseTotals,
  presenceOf,
  todayPeriod,
  totalsQuery,
  windowOf,
} from '../src/aw/model.js';
import {
  AFK_EVENTS,
  BUCKETS,
  CLASSES,
  QUERY_TOTALS,
  WINDOW_EVENTS,
} from './helpers/fakeActivityWatch.js';

const NOW = Date.UTC(2026, 11, 23, 16, 0, 0);
const STALE = 3 * 60_000;

test('one computer per host, keyed on the bucket type and host name', () => {
  assert.deepEqual(computersOf(BUCKETS), [
    {
      hostname: 'desk-pc',
      afk: 'aw-watcher-afk_desk-pc',
      window: 'aw-watcher-window_desk-pc',
      afkEnd: Date.UTC(2026, 11, 23, 15, 59, 55),
      windowEnd: Date.UTC(2026, 11, 23, 15, 59, 59),
    },
    {
      hostname: 'laptop',
      afk: 'aw-watcher-afk_laptop',
      window: 'aw-watcher-window_laptop',
      afkEnd: Date.UTC(2026, 11, 23, 9, 30),
      windowEnd: Date.UTC(2026, 11, 23, 9, 30),
    },
  ]);
  // A Wayland watcher, a web watcher, a second AFK watcher on the same host.
  const computers = computersOf({
    'aw-watcher-window-wayland_desk-pc': {
      id: 'aw-watcher-window-wayland_desk-pc',
      type: 'currentwindow',
      hostname: 'desk-pc',
      metadata: { end: '2026-12-23T16:00:00Z' },
    },
    'aw-watcher-web-firefox_desk-pc': { type: 'web.tab.current', hostname: 'desk-pc' },
    'aw-watcher-afk_desk-pc': BUCKETS['aw-watcher-afk_desk-pc'],
    'awatcher-afk_desk-pc': {
      id: 'awatcher-afk_desk-pc',
      type: 'afkstatus',
      hostname: 'desk-pc',
      metadata: { end: '2026-12-22T10:00:00Z' },
    },
  });
  assert.equal(computers.length, 1);
  assert.equal(computers[0].afk, 'aw-watcher-afk_desk-pc', 'the most recent one');
  assert.equal(computers[0].window, 'aw-watcher-window-wayland_desk-pc');
  assert.deepEqual(computersOf(null), []);
});

test('presence: the last AFK event, stale data is away', () => {
  assert.deepEqual(presenceOf(AFK_EVENTS[0], NOW, STALE), {
    active: true,
    stale: false,
    since: Date.UTC(2026, 11, 23, 15, 40),
  });
  const away = { ...AFK_EVENTS[0], data: { status: 'afk' } };
  assert.equal(presenceOf(away, NOW, STALE).active, false);
  assert.deepEqual(presenceOf(AFK_EVENTS[0], NOW + 10 * 60_000, STALE), {
    active: false,
    stale: true,
    since: Date.UTC(2026, 11, 23, 15, 59, 55),
  });
  assert.equal(presenceOf(null, NOW, STALE).stale, true);
  assert.deepEqual(windowOf(WINDOW_EVENTS[0], NOW, STALE), {
    app: 'firefox',
    title: 'ActivityWatch documentation — Mozilla Firefox',
  });
  assert.deepEqual(windowOf(WINDOW_EVENTS[0], NOW + 10 * 60_000, STALE), { app: '', title: '' });
});

test('the day periods, from local midnight, across a DST change', () => {
  assert.equal(
    todayPeriod(NOW, 'Europe/Paris'),
    '2026-12-22T23:00:00.000Z/2026-12-23T23:00:00.000Z',
  );
  // 30/03/2026: the day after the spring change in Paris.
  const days = lastDays(Date.UTC(2026, 2, 30, 10, 0), 'Europe/Paris');
  assert.equal(days.length, 7);
  assert.deepEqual(days.at(-1), {
    date: '2026-03-30',
    period: '2026-03-29T22:00:00.000Z/2026-03-30T22:00:00.000Z',
  });
  assert.equal(days.at(-2).date, '2026-03-29');
  assert.equal(days.at(-2).period.slice(0, 24), '2026-03-28T23:00:00.000Z');
});

test("today's totals and the category with its subcategories", () => {
  assert.deepEqual(parseTotals(QUERY_TOTALS, ['Work']), {
    activeSeconds: 6595,
    categorySeconds: 6595,
  });
  assert.equal(parseTotals(QUERY_TOTALS, ['work', 'PROGRAMMING']).categorySeconds, 4795);
  assert.equal(parseTotals(QUERY_TOTALS, ['Media']).categorySeconds, 0);
  assert.equal(parseTotals(QUERY_TOTALS, []).categorySeconds, 0);
  assert.deepEqual(parseTotals(null), { activeSeconds: 0, categorySeconds: 0 });
});

test('the categories of the web UI, double-encoded or never saved', () => {
  const rules = parseClasses(CLASSES);
  assert.equal(rules.length, 4);
  assert.deepEqual(rules[1], [
    ['Work', 'Programming'],
    { type: 'regex', regex: 'Visual Studio Code|ActivityWatch', ignore_case: true },
  ]);
  assert.deepEqual(parseClasses(JSON.stringify(CLASSES)), rules);
  assert.equal(parseClasses(null), null);
  assert.deepEqual(parseClasses([{ name: 'bad' }]), []);
  assert.ok(hasCategory(rules, ['work']));
  assert.ok(hasCategory(rules, ['Work', 'Programming']));
  assert.ok(!hasCategory(rules, ['Games']));
  assert.ok(!hasCategory(null, ['Work']));
});

test('the query quotes the bucket ids and the rules as JSON', () => {
  const lines = totalsQuery({ afk: 'aw-watcher-afk_a"b', window: 'w' }, [
    [['W'], { type: 'none' }],
  ]);
  assert.equal(lines[0], 'afk = flood(query_bucket("aw-watcher-afk_a\\"b"));');
  assert.match(lines.join('\n'), /categorize\(win, \[\[\["W"\],\{"type":"none"\}\]\]\);/);
  assert.match(totalsQuery({ afk: 'a', window: 'w' }, null).at(-1), /"categories": \[\]/);
});
