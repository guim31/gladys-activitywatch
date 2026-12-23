// -----------------------------------------------------------------------------
// The configuration: the server addresses as users type them, the category,
// the defaults.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseCategory, parseServer, parseServers } from '../src/config.js';

test('a server address, as typed or copied from the browser', () => {
  assert.deepEqual(parseServer('192.0.2.30'), {
    url: 'http://192.0.2.30:5600',
    host: '192.0.2.30:5600',
  });
  assert.equal(parseServer('192.0.2.30:5601').url, 'http://192.0.2.30:5601');
  assert.equal(parseServer('desk-pc.local').url, 'http://desk-pc.local:5600');
  assert.equal(
    parseServer('http://192.0.2.30:5600/#/activity/desk-pc').url,
    'http://192.0.2.30:5600',
  );
  assert.equal(parseServer('http://192.0.2.30:5600/api/0/buckets/').url, 'http://192.0.2.30:5600');
  assert.equal(parseServer('https://aw.example.org/aw/').url, 'https://aw.example.org/aw');
  assert.equal(parseServer('[2001:db8::1]').url, 'http://[2001:db8::1]:5600');
  assert.equal(parseServer('ftp://192.0.2.30'), null);
  assert.equal(parseServer('http://user:pass@192.0.2.30'), null, 'no credentials in the address');
  assert.equal(parseServer(''), null);
});

test('several servers, separated by commas, spaces or semicolons, without duplicates', () => {
  const { servers, invalid } = parseServers('192.0.2.30, 192.0.2.31;http://192.0.2.30:5600 x:y:z');
  assert.deepEqual(
    servers.map((server) => server.url),
    ['http://192.0.2.30:5600', 'http://192.0.2.31:5600'],
  );
  assert.deepEqual(invalid, ['x:y:z']);
});

test('the category is a path of the web UI', () => {
  assert.deepEqual(parseCategory(' Work > Programming '), ['Work', 'Programming']);
  assert.deepEqual(parseCategory('Work>'), ['Work']);
  assert.deepEqual(parseCategory(''), []);
  assert.deepEqual(parseCategory(undefined), []);
});

test('defaults and normalization', () => {
  assert.deepEqual(normalizeConfig({}), {
    servers: [],
    invalid: [],
    hostTyped: false,
    apiKey: '',
    category: [],
    showTitle: false,
    pollIntervalMs: 30_000,
    language: 'fr',
  });
  const config = normalizeConfig({
    host: '192.0.2.30',
    api_key: ' key ',
    show_title: 'true',
    poll_interval: '10',
    language: 'es',
  });
  assert.equal(config.apiKey, 'key');
  assert.equal(config.showTitle, true);
  assert.equal(config.pollIntervalMs, 10_000);
  assert.equal(config.language, 'es');
  assert.equal(normalizeConfig({ poll_interval: '5', language: 'it' }).pollIntervalMs, 30_000);
});

test('host names and categories as external ids: lossless, or with a hash', async () => {
  const { slug } = await import('../src/devices.js');
  assert.equal(slug('desk-pc'), 'desk-pc');
  assert.equal(slug('Desk-PC.local'), 'desk-pc.local', 'the case alone is not a loss');
  assert.match(slug('Bureau de Zoé'), /^bureau-de-zo-[0-9a-f]{8}$/);
  assert.notEqual(slug('Зоя'), slug('Иван'));
  assert.match(slug('Зоя'), /^[0-9a-f]{8}$/);
});
