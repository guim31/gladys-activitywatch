// -----------------------------------------------------------------------------
// The `computers` widget: valid content within the core budget (SDK
// validateWidgetContent), in the four languages, every optional block hidden
// by its setting, one computer or all, a message before the configuration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { BASE_CONFIG, FakeActivityWatch, computerId, createWorld } from './helpers/world.js';

async function content(w, options = {}) {
  const ack = await w.fake.widgetGet('computers', { settings: {}, language: 'en', ...options });
  assert.equal(ack.success, true, ack.error);
  return ack.data.content;
}

function checkBudget(value) {
  assert.deepEqual(validateWidgetContent(value), []);
  const count = (types) => value.components.filter((c) => types.includes(c.type)).length;
  assert.ok(value.components.length <= 8);
  assert.ok(count(['text']) <= 2);
  assert.ok(count(['value', 'gauge']) <= 6);
}

test('active time, category, 7 days and the computers, in every language', async (t) => {
  const w = await createWorld({ config: { ...BASE_CONFIG, category: 'Work' } });
  t.after(() => w.app.stop());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const value = await content(w, { language });
    checkBudget(value);
    assert.deepEqual(
      value.components.map((c) => c.type),
      ['value', 'value', 'chart', 'status'],
    );
  }
  const value = await content(w);
  assert.equal(value.components[0].value, '3 h 20');
  assert.equal(value.components[1].label, 'Work');
  assert.equal(value.components[1].value, '1 h 50');
  assert.deepEqual(value.components[2].series[0].points.at(-1), {
    t: '2026-12-23T12:00:00.000Z',
    v: 200,
  });
  assert.equal(value.components[2].series[0].points.length, 7);
  assert.deepEqual(
    value.components[3].items.map((item) => [item.label, item.value, item.color]),
    [
      ['desk-pc', 'In use · firefox', 'success'],
      ['laptop', 'Off', 'neutral'],
    ],
  );
});

test('each optional block has a setting to hide it; one computer at a time', async (t) => {
  const w = await createWorld({ config: { ...BASE_CONFIG, category: 'Work' } });
  t.after(() => w.app.stop());
  const value = await content(w, {
    settings: {
      computer: computerId(w.gladys, 'laptop').device,
      show_category: false,
      show_chart: false,
      show_app: false,
    },
  });
  checkBudget(value);
  assert.deepEqual(
    value.components.map((c) => c.type),
    ['value', 'status'],
  );
  assert.equal(value.components[0].value, '1 h 30');
  assert.equal(value.components[1].items.length, 1);
  const desk = await content(w, {
    settings: { computer: computerId(w.gladys).device, show_app: 'false' },
  });
  assert.equal(desk.components.at(-1).items[0].value, 'In use');
});

test('the name given in Gladys, and a refresh when a device is renamed', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  const device = w.fake.discoveredDevices[0];
  const before = w.fake.widgetRefreshes.length;
  await w.fake.deviceCreated({ ...device, name: 'Office' });
  await w.fake.deviceUpdated({ ...device, name: 'Office' });
  assert.ok(w.fake.widgetRefreshes.length > before);
  const value = await content(w);
  assert.equal(value.components.at(-1).items[0].label, 'Office');
});

test('a message before the configuration, or when a server never answered', async (t) => {
  const none = await createWorld({ config: { language: 'fr' } });
  t.after(() => none.app.stop());
  const value = await content(none, { language: 'fr' });
  checkBudget(value);
  assert.match(value.components[0].text, /Saisissez l'adresse/);
  const server = new FakeActivityWatch();
  server.online = false;
  const down = await createWorld({ server });
  t.after(() => down.app.stop());
  assert.match((await content(down)).components[0].text, /No answer/);
  const gone = await content(down, { settings: { computer: 'ext:x:computer:old' } });
  assert.equal(gone.components[0].type, 'text');
});
