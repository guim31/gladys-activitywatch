// -----------------------------------------------------------------------------
// The hub against the fake ActivityWatch servers: devices and states, the
// presence (stale data = away, never an error), the scene events and their
// persistence, the errors, the day, several servers.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_CONFIG,
  FakeActivityWatch,
  START,
  URL_1,
  computerId,
  createAll,
  createWorld,
  tick,
} from './helpers/world.js';

const MINUTE = 60_000;

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const state = (w, key, host = 'desk-pc') =>
  w.fake.lastState(computerId(w.gladys, host).feature(key));
const events = (w) => w.fake.sceneEvents.map((event) => event.key);

test('one device per computer, with presence, application and active time', async (t) => {
  const w = await world(t);
  await createAll(w);
  const devices = w.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => device.name),
    ['desk-pc', 'laptop'],
  );
  assert.equal(devices[0].external_id, computerId(w.gladys).device);
  assert.deepEqual(
    devices[0].features.map((feature) => feature.external_id.split(':').at(-1)),
    ['presence', 'app', 'active_today'],
  );
  assert.equal(devices[0].should_poll, false);
  assert.equal(state(w, 'presence'), 1);
  assert.equal(state(w, 'app'), 'firefox');
  assert.equal(state(w, 'active_today'), 110);
  // laptop wrote nothing since 09:30 UTC: off, away, no application, not an error.
  assert.equal(state(w, 'presence', 'laptop'), 0);
  assert.equal(state(w, 'app', 'laptop'), 'None');
  assert.equal(state(w, 'active_today', 'laptop'), 90);
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.deepEqual(events(w), [], 'the first reading is not news');
  // laptop's buckets are stale: their last events are not asked for.
  assert.ok(!w.server.requests.some((r) => r.path.includes('_laptop/events')));
});

test('the window title and the category, when the options are on', async (t) => {
  const w = await world(t, {
    config: { ...BASE_CONFIG, show_title: true, category: 'Work', language: 'fr' },
  });
  await createAll(w);
  const names = w.fake.discoveredDevices[0].features.map((feature) => feature.name);
  assert.deepEqual(names, [
    'Au clavier',
    'Application au premier plan',
    'Titre de la fenêtre',
    "Temps d'activité aujourd'hui",
    "Temps Work aujourd'hui",
  ]);
  assert.equal(state(w, 'title'), 'ActivityWatch documentation — Mozilla Firefox');
  // Work and its subcategory Programming: the whole active time of the fixture.
  assert.equal(state(w, 'category-work'), 110);
  assert.equal(state(w, 'title', 'laptop'), 'Aucune');
  // A text feature without history: the title changes all day long.
  const title = w.fake.discoveredDevices[0].features[2];
  assert.equal(title.keep_history, false);

  await w.fake.configUpdated({ ...w.gladys.config, category: 'work > programming' });
  await createAll(w);
  assert.equal(state(w, 'category-work-programming'), 80);
  assert.equal(
    w.fake.discoveredDevices[0].features.at(-1).name,
    "Temps work > programming aujourd'hui",
  );
});

test('away, then back: the two scene events, with their durations', async (t) => {
  const w = await world(t);
  await tick(w, MINUTE);
  // The AFK watcher dates "away" back to the last input: 16:01.
  await tick(w, MINUTE, { active: false });
  assert.equal(state(w, 'presence'), 0);
  assert.deepEqual(events(w), ['computer_away']);
  assert.deepEqual(w.fake.sceneEvents[0].data, {
    computer: computerId(w.gladys).device,
    computer_name: 'desk-pc',
    active_minutes: 22,
    active_minutes_today: 110,
    turned_off: false,
  });
  await tick(w, 8 * MINUTE, { active: false });
  assert.equal(events(w).length, 1, 'once per transition');
  await tick(w, MINUTE);
  assert.equal(state(w, 'presence'), 1);
  assert.deepEqual(events(w), ['computer_away', 'computer_active']);
  assert.deepEqual(w.fake.sceneEvents[1].data, {
    computer: computerId(w.gladys).device,
    computer_name: 'desk-pc',
    away_minutes: 9,
    app: 'firefox',
  });
});

test('the name given in Gladys goes into the scene events', async (t) => {
  const w = await world(t);
  const device = w.fake.discoveredDevices[0];
  await w.fake.deviceCreated({ ...device, name: 'Office computer' });
  await tick(w, MINUTE, { active: false });
  assert.equal(w.fake.sceneEvents[0].data.computer_name, 'Office computer');
});

test('a server that stops answering is a computer turned off, not an error', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.server.online = false;
  w.clock.advance(MINUTE);
  await w.hub.poll();
  assert.equal(state(w, 'presence'), 1, 'one missed answer is not a computer off');
  assert.deepEqual(events(w), []);
  w.clock.advance(30_000);
  await w.hub.poll();
  assert.equal(state(w, 'presence'), 0);
  assert.equal(state(w, 'app'), 'None');
  assert.equal(state(w, 'active_today'), 110, 'today keeps its time');
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.deepEqual(events(w), ['computer_away']);
  // Active from 15:40 to the last answer of the server, 16:00.
  assert.equal(w.fake.sceneEvents[0].data.active_minutes, 20);
  assert.equal(w.fake.sceneEvents[0].data.turned_off, true);
  const transport = () =>
    w.fake.transports.findLast((entry) => entry.device_external_id === computerId(w.gladys).device)
      .transport;
  assert.equal(transport(), 'unreachable');

  // Turned on again at 16:10: a new AFK event.
  w.server.online = true;
  w.clock.time = START + 10 * MINUTE;
  w.server.presence('desk-pc', true, w.clock.now());
  await w.hub.poll();
  assert.equal(state(w, 'presence'), 1);
  assert.deepEqual(events(w), ['computer_away', 'computer_active']);
  assert.equal(w.fake.sceneEvents[1].data.away_minutes, 10);
  assert.equal(transport(), 'local');
});

test('a server error other than no answer keeps the computers a while, then away', async (t) => {
  const w = await world(t);
  w.server.answer = { status: 502, body: 'Bad Gateway' };
  for (let i = 0; i < 2; i += 1) {
    w.clock.advance(MINUTE);
    await w.hub.poll();
  }
  assert.equal(state(w, 'presence'), 1);
  assert.deepEqual(events(w), []);
  w.clock.advance(2 * MINUTE);
  await w.hub.poll();
  assert.equal(state(w, 'presence'), 0, 'no fresh data for more than 3 minutes');
  assert.deepEqual(events(w), ['computer_away']);
});

test('a failed query keeps the totals and the presence', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, category: 'Work' } });
  const handle = w.server.handle.bind(w.server);
  w.server.handle = (url, options) =>
    url.endsWith('/query/')
      ? { status: 400, headers: {}, body: '{"message":"Regex"}' }
      : handle(url, options);
  const queries = () => w.server.requests.filter((r) => r.path === '/api/0/query/').length;
  await tick(w, 2 * MINUTE);
  const after = queries();
  await tick(w, MINUTE);
  await tick(w, MINUTE);
  assert.equal(queries(), after, 'a failed query waits before it is tried again');
  await tick(w, MINUTE, { active: false });
  assert.equal(state(w, 'active_today'), 110);
  assert.equal(state(w, 'presence'), 0);
  assert.deepEqual(events(w), ['computer_away']);
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('a computer whose buckets are deleted leaves; the same host on two servers is stable', async (t) => {
  const w = await world(t);
  delete w.server.buckets['aw-watcher-afk_laptop'];
  delete w.server.buckets['aw-watcher-window_laptop'];
  await tick(w, MINUTE);
  assert.deepEqual(
    w.fake.discoveredDevices.map((device) => device.name),
    ['desk-pc'],
  );
});

test('a server off since the start is remembered from /data', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  const server = new FakeActivityWatch();
  server.online = false;
  const w = await world(t, { server, dataDir: first.dataDir });
  assert.deepEqual(
    w.fake.discoveredDevices.map((device) => device.name),
    ['desk-pc', 'laptop'],
  );
  assert.equal(w.fake.connectionStatus.connected, true);
  await createAll(w);
  assert.equal(state(w, 'presence'), 0);
  assert.equal(state(w, 'active_today'), 0, 'nothing known about today');
});

test('a server that never answered is an error, with its address', async (t) => {
  const server = new FakeActivityWatch();
  server.online = false;
  const w = await world(t, { server });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /^192\.0\.2\.30:5600: No answer/);
  assert.match(w.fake.connectionStatus.message.fr, /Pas de réponse/);
  assert.deepEqual(w.fake.discoveredDevices, []);
});

test('a restart neither repeats nor loses an event', async (t) => {
  const first = await createWorld();
  await tick(first, MINUTE, { active: false });
  assert.deepEqual(events(first), ['computer_away']);
  await first.app.stop();

  // Same state after the restart: nothing new.
  const w = await world(t, { server: first.server, dataDir: first.dataDir, clock: first.clock });
  assert.deepEqual(events(w), []);
  // Back while the integration was down: announced at the first reading.
  w.clock.advance(MINUTE);
  w.server.presence('desk-pc', true, w.clock.now());
  await w.hub.poll();
  assert.deepEqual(events(w), ['computer_active']);
});

test('an event Gladys refuses is tried again at the next reading', async (t) => {
  const w = await world(t);
  const publish = w.gladys.publishSceneEvent.bind(w.gladys);
  let refuse = true;
  w.gladys.publishSceneEvent = async (key, data) => {
    if (refuse) {
      throw new Error('HTTP 500');
    }
    return publish(key, data);
  };
  await tick(w, MINUTE, { active: false });
  assert.deepEqual(events(w), []);
  refuse = false;
  await tick(w, MINUTE, { active: false });
  assert.deepEqual(events(w), ['computer_away']);
});

test('the API key goes in a Bearer header; a wrong one is a configuration error', async (t) => {
  const server = new FakeActivityWatch({ apiKey: 'k3y-for-tests' });
  const refused = await world(t, { server });
  assert.equal(refused.fake.connectionStatus.connected, false);
  assert.match(refused.fake.connectionStatus.message.en, /API key refused/);

  const w = await world(t, { server, config: { ...BASE_CONFIG, api_key: ' k3y-for-tests ' } });
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.server.requests.at(-1).options.headers.authorization, 'Bearer k3y-for-tests');
  // A key refused after it worked is still a configuration error, not a computer off.
  w.server.apiKey = 'another';
  await tick(w, MINUTE);
  assert.equal(w.fake.connectionStatus.connected, false);
});

test('an address that is not ActivityWatch, a missing or invalid address', async (t) => {
  const server = new FakeActivityWatch();
  server.answer = { status: 200, body: '<html>router</html>' };
  const w = await world(t, { server });
  assert.match(w.fake.connectionStatus.message.en, /does not answer like ActivityWatch/);

  const none = await world(t, { config: { language: 'en' } });
  assert.match(none.fake.connectionStatus.message.en, /Enter the address/);
  const invalid = await world(t, { config: { host: '192.0.2.30, ftp://x' } });
  assert.match(invalid.fake.connectionStatus.message.en, /not valid/);
});

test('today starts again at midnight, in the time zone of Gladys', async (t) => {
  const w = await world(t);
  const queries = () =>
    w.server.requests.filter((r) => r.path === '/api/0/query/' && r.body.timeperiods.length === 1);
  assert.equal(
    queries().at(-1).body.timeperiods[0],
    '2026-12-22T23:00:00.000Z/2026-12-23T23:00:00.000Z',
  );
  // 00:00:30 in Paris; the server is off (the computer sleeps): today is zero.
  w.server.online = false;
  w.clock.time = Date.UTC(2026, 11, 23, 23, 0, 30);
  await w.hub.poll();
  assert.equal(state(w, 'active_today'), 0);
  w.server.online = true;
  w.server.totals('desk-pc', 30);
  await tick(w, MINUTE);
  assert.equal(
    queries().at(-1).body.timeperiods[0],
    '2026-12-23T23:00:00.000Z/2026-12-24T23:00:00.000Z',
  );
  assert.equal(state(w, 'active_today'), 1);
});

test("today's totals are queried once a minute at most, and on a change", async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, poll_interval: '10' } });
  const count = () =>
    w.server.requests.filter((r) => r.path === '/api/0/query/' && r.body.timeperiods.length === 1)
      .length;
  const before = count();
  for (let i = 0; i < 5; i += 1) {
    await tick(w, 10_000);
  }
  assert.equal(count() - before, 0);
  await tick(w, 10_000);
  assert.equal(count() - before, 1, 'after a minute');
  await tick(w, 10_000, { active: false });
  assert.equal(count() - before, 2, 'when the presence changes');
});

test('several servers: their computers, the same host only once', async (t) => {
  const second = new FakeActivityWatch();
  second.buckets = {};
  second.addComputer('kitchen-pc', START - 2000);
  second.addComputer('desk-pc', START - 2000);
  const w = await world(t, {
    second,
    config: { ...BASE_CONFIG, host: '192.0.2.30, http://192.0.2.31:5600/#/activity' },
  });
  assert.deepEqual(
    w.fake.discoveredDevices.map((device) => device.name),
    ['desk-pc', 'kitchen-pc', 'laptop'],
  );
  assert.equal(w.fake.connectionStatus.connected, true);
  // desk-pc of the second server is idle-fresh, of the first in use and fresher:
  // whatever the order of the answers, the first one wins, poll after poll.
  for (let i = 0; i < 4; i += 1) {
    await tick(w, 10_000);
    assert.equal(w.hub.computers.get('desk-pc').serverUrl, URL_1);
  }
  assert.deepEqual(events(w), []);
});

test('the device added in Gladys gets its states again', async (t) => {
  const w = await world(t);
  const device = w.fake.discoveredDevices[0];
  const before = w.fake.bodies('POST', '/state').length;
  await w.fake.deviceCreated(device);
  assert.ok(w.fake.bodies('POST', '/state').length > before);
  assert.equal(state(w, 'presence'), 1);
});

test('the categories are read from the server, a missing one is reported', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, category: 'Games' } });
  const query = w.server.requests.find(
    (r) => r.path === '/api/0/query/' && r.body.timeperiods.length === 1,
  );
  assert.match(query.body.query.join('\n'), /categorize\(win, \[\[\["Work"\]/);
  assert.equal(state(w, 'category-games'), 0);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(JSON.stringify(ack.data), /Category \\"Games\\" not found/);
  assert.equal(URL_1, 'http://192.0.2.30:5600');
});
