// -----------------------------------------------------------------------------
// The "Test the connection" action and the "Read the computer activity" scene
// action: a success resolves (green in Gladys), a failure throws the
// multi-language message (red), never a resolved "it failed".
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_CONFIG, FakeActivityWatch, computerId, createWorld, tick } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

test('test_connection lists the computers of each server', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, language: 'fr' } });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.equal(ack.data.message.en, '192.0.2.30:5600: desk-pc in use (firefox), laptop off.');
  assert.equal(ack.data.message.fr, '192.0.2.30:5600 : desk-pc utilisé (firefox), laptop éteint.');
});

test('test_connection fails, in red, when a server cannot be read', async (t) => {
  const server = new FakeActivityWatch();
  server.online = false;
  const w = await world(t, { server });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^Échec de la connexion : 192\.0\.2\.30:5600: Pas de réponse/);
  assert.match(ack.error.en, /^Connection failed: 192\.0\.2\.30:5600: No answer/);

  const none = await world(t, { config: { language: 'en' } });
  const empty = await none.fake.action('test_connection', {});
  assert.equal(empty.success, false);
  assert.match(empty.error.de, /Gib die Adresse/);
});

test('read_activity: one computer, as a sentence and as values', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, category: 'Work', language: 'fr' } });
  const ack = await w.fake.sceneAction('read_activity', {
    computer: computerId(w.gladys).device,
  });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data.outputs, {
    text: "desk-pc utilisé (firefox), 1 h 50 d'activité aujourd'hui, 1 h 50 en Work.",
    active: true,
    app: 'firefox',
    active_minutes_today: 110,
    category_minutes_today: 110,
  });
});

test('read_activity: every computer when none is chosen', async (t) => {
  const w = await world(t);
  await tick(w, 60_000, { active: false });
  const ack = await w.fake.sceneAction('read_activity', {});
  assert.equal(ack.success, true);
  assert.equal(
    ack.data.outputs.text,
    'desk-pc idle, 1 h 50 active today. laptop off, 1 h 30 active today.',
  );
  assert.equal(ack.data.outputs.active, false);
  assert.equal(ack.data.outputs.app, '');
  assert.equal(ack.data.outputs.active_minutes_today, 200);
});

test('read_activity fails, in red, on an unknown computer or without computers', async (t) => {
  const w = await world(t);
  const ack = await w.fake.sceneAction('read_activity', { computer: 'ext:other:computer:x' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pas de l'intégration/);

  const server = new FakeActivityWatch();
  server.buckets = {};
  const empty = await world(t, { server });
  const none = await empty.fake.sceneAction('read_activity', {});
  assert.equal(none.success, false);
  assert.match(none.error.es, /ningún ordenador/);
});
