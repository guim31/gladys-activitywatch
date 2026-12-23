// -----------------------------------------------------------------------------
// The container reads the servers on its own timer (should_poll: false, the
// core never polls the devices: GladysAssistant/Gladys#3198), wakes up just
// after midnight, and stops with the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CONFIG, createAll, createClock, createWorld } from './helpers/world.js';

const settle = async () => {
  for (let i = 0; i < 30; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const reads = (server) => server.requests.filter((r) => r.path === '/api/0/buckets/').length;

test('the internal timer reads the servers without any onPoll from Gladys', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const clock = createClock();
  const w = await createWorld({ clock, timers: true });
  t.after(() => w.app.stop());
  const polled = t.mock.method(w.hub, 'poll');
  await createAll(w);
  assert.ok(w.fake.discoveredDevices.every((device) => device.should_poll === false));
  const before = reads(w.server);
  for (let i = 0; i < 3; i += 1) {
    clock.advance(30_000);
    t.mock.timers.tick(30_000);
    await settle();
  }
  assert.equal(reads(w.server) - before, 3, 'one reading per interval');
  assert.ok(polled.mock.callCount() >= 3);
});

test('the timer wakes up just after midnight, sooner than the interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // 23:59:50 in Paris.
  const clock = createClock(Date.UTC(2026, 11, 23, 22, 59, 50));
  const w = await createWorld({
    clock,
    config: { ...BASE_CONFIG, poll_interval: '60' },
    timers: true,
  });
  t.after(() => w.app.stop());
  assert.equal(w.hub.nextDelay(), 10_000 + 5_000);
});

test('the timer stops with the integration', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = await createWorld({ timers: true });
  await w.app.stop();
  const before = w.server.requests.length;
  t.mock.timers.tick(60 * 60_000);
  await settle();
  assert.equal(w.server.requests.length, before);
});
