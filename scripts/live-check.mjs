// -----------------------------------------------------------------------------
// Live check against a real ActivityWatch server (aw-server-rust), outside the
// unit tests (they never touch the network). It writes events the way the
// watchers do (bucket creation, heartbeats, past events), then drives the
// integration through the SDK's fake Gladys with the real HTTP client:
//
//   AW_URL=http://<server>:5600 [AW_AUTH_URL=http://<server with [auth]>:5600] \
//   [AW_AUTH_KEY=<its key>] [LIVE_DATA_DIR=/data] TZ=Europe/Paris node scripts/live-check.mjs
//
// The server must be a throwaway one: the check writes into it.
// -----------------------------------------------------------------------------

import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { dayStart } from '../src/aw/model.js';
import { Store } from '../src/store.js';

process.env.LOG_LEVEL ??= 'warn';
const AW = process.env.AW_URL;
assert.ok(AW, 'AW_URL is required');
const HOST = `live-${Date.now().toString(36)}`;
const TZ = process.env.TZ || 'UTC';

async function api(path, { method = 'GET', body, key } = {}) {
  const response = await fetch(`${AW}/api/0${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  assert.ok(response.ok, `${method} ${path}: HTTP ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const afkId = `aw-watcher-afk_${HOST}`;
const windowId = `aw-watcher-window_${HOST}`;
const iso = (ms) => new Date(ms).toISOString();
const heartbeat = (bucket, data, at = Date.now(), pulsetime = 6) =>
  api(`/buckets/${bucket}/heartbeat?pulsetime=${pulsetime}`, {
    method: 'POST',
    body: { timestamp: iso(at), duration: 0, data },
  });

async function seed() {
  for (const [id, client, type] of [
    [afkId, 'aw-watcher-afk', 'afkstatus'],
    [windowId, 'aw-watcher-window', 'currentwindow'],
  ]) {
    await api(`/buckets/${id}`, { method: 'POST', body: { client, type, hostname: HOST } });
  }
  const midnight = dayStart(Date.now(), TZ);
  const start = Math.min(midnight + 30 * 60_000, Date.now() - 50 * 60_000);
  // 30 minutes active across midnight (15 of them today), 20 min away, 30 min active.
  await api(`/buckets/${afkId}/events`, {
    method: 'POST',
    body: [
      { timestamp: iso(midnight - 15 * 60_000), duration: 1800, data: { status: 'not-afk' } },
      { timestamp: iso(start), duration: 1200, data: { status: 'afk' } },
      { timestamp: iso(start + 20 * 60_000), duration: 1800, data: { status: 'not-afk' } },
    ],
  });
  await api(`/buckets/${windowId}/events`, {
    method: 'POST',
    body: [
      {
        timestamp: iso(midnight - 15 * 60_000),
        duration: 1800,
        data: { app: 'code', title: 'hub.js - gladys - Visual Studio Code' },
      },
      {
        timestamp: iso(start + 20 * 60_000),
        duration: 1200,
        data: { app: 'firefox', title: 'GitHub - Mozilla Firefox' },
      },
      {
        timestamp: iso(start + 40 * 60_000),
        duration: 600,
        data: { app: 'vlc', title: 'holidays.mkv - VLC media player' },
      },
    ],
  });
  await api('/settings/classes', {
    method: 'POST',
    body: [
      { id: 0, name: ['Work'], rule: { type: 'regex', regex: 'GitHub' } },
      {
        id: 1,
        name: ['Work', 'Programming'],
        rule: { type: 'regex', regex: 'visual studio code', ignore_case: true },
      },
      { id: 2, name: ['Media'], rule: { type: 'regex', regex: 'VLC' } },
      { id: 3, name: ['Uncategorized'], rule: { type: 'none' } },
    ],
  });
  await heartbeat(afkId, { status: 'not-afk' });
  await heartbeat(windowId, { app: 'firefox', title: 'Gladys - Mozilla Firefox' });
}

async function integration(config) {
  const gladys = createFakeGladys({ config });
  const app = registerHandlers(gladys, {
    store: new Store(mkdtempSync(join(process.env.LIVE_DATA_DIR ?? tmpdir(), 'aw-live-'))),
    timers: false,
    timeZone: TZ,
  });
  await gladys.connect();
  await app.ready;
  return { gladys, fake: gladys.fake, app, hub: app.hub };
}

const results = [];
const step = (name) => results.push(name) && console.log(`ok - ${name}`);

await seed();
const w = await integration({ host: AW, category: 'Work', show_title: true, language: 'en' });
try {
  const device = w.fake.discoveredDevices.find((d) => d.name === HOST);
  assert.ok(device, `device ${HOST} discovered`);
  await w.fake.deviceCreated(device);
  const state = (key) => w.fake.lastState(`${device.external_id}:${key}`);
  assert.equal(state('presence'), 1);
  assert.equal(state('app'), 'firefox');
  assert.equal(state('title'), 'Gladys - Mozilla Firefox');
  // 15 min after midnight + 30 min = 45 (the part of yesterday is cut at midnight).
  assert.equal(state('active_today'), 45);
  // Work = GitHub (20) + Visual Studio Code after midnight (15); VLC is Media.
  assert.equal(state('category-work'), 35);
  assert.equal(w.fake.connectionStatus.connected, true);
  step('device, presence, app, title, active time cut at midnight, category with subcategories');

  await heartbeat(afkId, { status: 'afk' }, Date.now() + 1000);
  await w.hub.poll();
  assert.equal(state('presence'), 0);
  assert.deepEqual(
    w.fake.sceneEvents.map((e) => e.key),
    ['computer_away'],
  );
  await heartbeat(afkId, { status: 'not-afk' }, Date.now() + 2000);
  await w.hub.poll();
  assert.equal(state('presence'), 1);
  assert.deepEqual(
    w.fake.sceneEvents.map((e) => e.key),
    ['computer_away', 'computer_active'],
  );
  assert.equal(w.fake.sceneEvents[1].data.app, 'firefox');
  step('away then back: presence and both scene events');

  const action = await w.fake.sceneAction('read_activity', { computer: device.external_id });
  assert.equal(action.success, true, JSON.stringify(action.error));
  assert.equal(action.data.outputs.active, true);
  assert.equal(action.data.outputs.active_minutes_today, 45);
  console.log(`   ${action.data.outputs.text}`);
  const report = await w.fake.action('test_connection', {});
  assert.equal(report.success, true, JSON.stringify(report.error));
  console.log(`   ${JSON.stringify(report.data)}`);
  const widget = await w.fake.widgetGet('computers', { settings: {}, language: 'fr' });
  assert.equal(widget.success, true);
  assert.deepEqual(validateWidgetContent(widget.data.content), []);
  console.log(`   widget: ${widget.data.content.components.map((c) => c.type).join(', ')}`);
  step('scene action, test action, widget');
} finally {
  await w.app.stop();
}

// Nothing listens on this port of the server: a network error, named in the status.
const closed = new URL(AW);
closed.port = '5999';
const down = await integration({ host: closed.origin });
const ack = await down.fake.action('test_connection', {});
assert.equal(ack.success, false);
assert.match(ack.error.en, /No answer/);
await down.app.stop();
// A path that is not the API: the server answers 404.
const wrong = await integration({ host: `${AW}/nope` });
const wrongAck = await wrong.fake.action('test_connection', {});
assert.equal(wrongAck.success, false);
assert.match(wrongAck.error.en, /does not answer like ActivityWatch/);
await wrong.app.stop();
step('closed port and wrong path: refused with the reason');

if (process.env.AW_AUTH_URL) {
  const refused = await integration({ host: process.env.AW_AUTH_URL, api_key: 'wrong-key' });
  const refusedAck = await refused.fake.action('test_connection', {});
  assert.equal(refusedAck.success, false);
  assert.match(refusedAck.error.en, /API key refused/);
  await refused.app.stop();
  const accepted = await integration({
    host: process.env.AW_AUTH_URL,
    api_key: process.env.AW_AUTH_KEY,
  });
  const acceptedAck = await accepted.fake.action('test_connection', {});
  assert.equal(acceptedAck.success, true, JSON.stringify(acceptedAck.error));
  await accepted.app.stop();
  step('server with [auth] api_key: wrong key refused, right key accepted');
}

console.log(`${results.length} live checks passed`);
