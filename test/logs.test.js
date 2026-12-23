// -----------------------------------------------------------------------------
// Quiet logs (Guilhem, 13/10/2026): nothing at info for a normal reading
// cycle, one line when a server is lost and one when it is back, never the
// API key, even at debug.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CONFIG, FakeActivityWatch, createClock, createWorld, tick } from './helpers/world.js';

function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  t.mock.method(console, 'warn', record('err'));
  return {
    lines,
    clear: () => lines.splice(0),
    texts: () => lines.map((line) => line.text),
  };
}

async function world(t, options = {}) {
  const w = await createWorld({ clock: createClock(), ...options });
  t.after(() => w.app.stop());
  return w;
}

test('a normal reading cycle writes nothing at info, presence changes included', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  assert.ok(
    logs.texts().some((text) => text.includes('Connected to 192.0.2.30:5600: 2 computer(s)')),
    'the start is logged',
  );
  logs.clear();
  for (let i = 0; i < 5; i += 1) {
    await tick(w, 30_000, { active: i % 2 === 0 });
  }
  assert.deepEqual(logs.texts(), []);
});

test('a server lost is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await world(t);
  logs.clear();
  w.server.online = false;
  for (let i = 0; i < 6; i += 1) {
    w.clock.advance(60_000);
    await w.hub.poll();
  }
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /ECONNREFUSED \(computer off\?\)/);
  logs.clear();
  w.server.online = true;
  await tick(w, 60_000);
  await tick(w, 60_000);
  assert.equal(logs.lines.length, 1, logs.texts().join('\n'));
  assert.match(logs.lines[0].text, /answers again after 6 min/);
});

test('never the API key, even at debug', async (t) => {
  const logs = captureLogs(t, 'debug');
  const server = new FakeActivityWatch({ apiKey: 'k3y-never-logged' });
  const w = await world(t, { server, config: { ...BASE_CONFIG, api_key: 'k3y-never-logged' } });
  await w.fake.sceneAction('read_activity', {});
  await w.fake.action('test_connection', {});
  const refused = await world(t, { server, config: { ...BASE_CONFIG, api_key: 'wrong-k3y' } });
  await refused.hub.poll();
  const text = logs.texts().join('\n');
  assert.ok(!text.includes('k3y-never-logged'), 'never the key');
  assert.ok(!text.includes('wrong-k3y'), 'never a refused key');
});
