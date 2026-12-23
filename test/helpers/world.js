// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake ActivityWatch servers on
// a fake network, a temporary /data, a manual clock and the Paris time zone,
// with the integration wired on top through registerHandlers. No timer runs
// unless `timers: true` (with node:test mock timers): the tests read the
// servers with `world.hub.poll()`.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FakeActivityWatch, createNetwork } from './fakeActivityWatch.js';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const URL_1 = 'http://192.0.2.30:5600';
export const URL_2 = 'http://192.0.2.31:5600';
export const TIME_ZONE = 'Europe/Paris';
// The fixtures were captured on 23/12/2026; the tests start at 16:00 UTC
// (17:00 in Paris): desk-pc wrote 5 seconds ago, laptop at 09:30 UTC.
export const START = Date.UTC(2026, 11, 23, 16, 0, 0);

export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const BASE_CONFIG = { host: '192.0.2.30', language: 'en' };

export async function createWorld({
  clock = createClock(),
  server,
  second,
  config = BASE_CONFIG,
  devices = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-activitywatch-')),
  timings = {},
  timers = false,
} = {}) {
  const aw = server ?? new FakeActivityWatch();
  const aw2 = second ?? new FakeActivityWatch();
  const network = createNetwork({ [URL_1]: aw, [URL_2]: aw2 });
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    request: network.request,
    timers,
    timings,
    now: clock.now,
    timeZone: TIME_ZONE,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return {
    gladys,
    fake: gladys.fake,
    server: aw,
    second: aw2,
    app,
    hub: app.hub,
    clock,
    dataDir,
  };
}

export const computerId = (gladys, host = 'desk-pc') => gladys.externalIds('computer', host);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

/** The watchers keep writing on desk-pc while the clock moves on. */
export async function tick(world, ms, { active = true, host = 'desk-pc' } = {}) {
  world.clock.advance(ms);
  world.server.presence(host, active, world.clock.now());
  await world.hub.poll();
}

export { FakeActivityWatch };
