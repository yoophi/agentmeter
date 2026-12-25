import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { handle } from './handler.mjs';

// D1 is SQLite, so the real migration and queries run against node:sqlite.
function fakeEnv() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./migrations/0001_latest.sql', import.meta.url), 'utf8'));
  const prepare = sql => {
    const statement = db.prepare(sql);
    const bound = values => ({
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) }),
    });
    return { bind: (...values) => bound(values), ...bound([]) };
  };
  return { DB: { prepare }, WRITE_TOKEN: 'write', READ_PASSWORD: 'read' };
}

const reader = { Authorization: `Basic ${btoa('agentmeter:read')}` };
const writer = { Authorization: 'Bearer write' };
const call = (env, path, init) => handle(new Request(`https://a.example${path}`, init), env, '<html>page</html>');
const put = (env, body, headers = writer, name = 'home') => call(env, `/api/dashboard/${name}`, { method: 'PUT', body, headers });

test('the reader sees the last pushed dashboard with its receive time', async () => {
  const env = fakeEnv();
  assert.equal((await call(env, '/api/dashboard', { headers: reader })).status, 404);
  assert.equal((await put(env, '{"panes":[{"name":"old"}]}')).status, 204);
  assert.equal((await put(env, '{"panes":[{"name":"claude"}],"received_at":"forged"}')).status, 204);
  const response = await call(env, '/api/dashboard', { headers: reader });
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const data = await response.json();
  assert.deepEqual(data.panes.map(pane => pane.name), ['claude']);
  assert.ok(Math.abs(Date.now() - new Date(data.received_at)) < 5000);
  assert.match(await (await call(env, '/', { headers: reader })).text(), /page/);
});

test('two computers keep separate values on one dashboard', async () => {
  const env = fakeEnv();
  await put(env, '{"panes":[{"display":"Codex"}],"timezone":"UTC"}', writer, 'work');
  await put(env, '{"panes":[{"display":"Claude Code"},{"display":"Codex"}],"timezone":"UTC"}', writer, 'home');
  await put(env, '{"panes":[{"display":"Claude Code"}],"timezone":"UTC"}', writer, 'home');
  const data = await (await call(env, '/api/dashboard', { headers: reader })).json();
  assert.deepEqual(data.panes.map(pane => pane.display), ['Claude Code · home', 'Codex · work']);
  assert.deepEqual(data.sources.map(source => source.name), ['home', 'work']);
  assert.equal(data.received_at, data.sources.map(source => source.received_at).sort().at(-1));
  for (const name of ['', 'Home', 'a/b', 'x'.repeat(33)]) {
    assert.notEqual((await put(env, '{"panes":[]}', writer, name)).status, 204, name);
  }
});

test('each credential opens only its own direction', async () => {
  const env = fakeEnv();
  for (const headers of [{}, writer, { Authorization: `Basic ${btoa('agentmeter:nope')}` }]) {
    for (const path of ['/', '/api/dashboard']) {
      const response = await call(env, path, { headers });
      assert.equal(response.status, 401);
      assert.match(response.headers.get('WWW-Authenticate'), /^Basic/);
    }
  }
  for (const headers of [{}, reader]) assert.equal((await put(env, '{"panes":[]}', headers)).status, 401);
});

test('the reader gets in however the phone mangles the login', async () => {
  const env = fakeEnv();
  for (const login of ['Agentmeter:read', 'agentmeter :read ', 'agentmeter:read\n', ':read']) {
    assert.equal((await call(env, '/', { headers: { Authorization: `Basic ${btoa(login)}` } })).status, 200, login);
  }
  for (const header of ['Basic', 'Basic !!', `Basic ${btoa('read')}`, `Basic ${btoa('agentmeter:')}`, `Basic ${btoa('agentmeter:Read')}`, 'Bearer read']) {
    assert.equal((await call(env, '/', { headers: { Authorization: header } })).status, 401, header);
  }
});

test('unset secrets keep the door closed', async () => {
  const env = { ...fakeEnv(), WRITE_TOKEN: undefined, READ_PASSWORD: undefined };
  assert.equal((await put(env, '{"panes":[]}', { Authorization: 'Bearer undefined' })).status, 401);
  const headers = { Authorization: `Basic ${btoa('agentmeter:undefined')}` };
  assert.equal((await call(env, '/', { headers })).status, 401);
});

test('a bad body never replaces the last value', async () => {
  const env = fakeEnv();
  await put(env, '{"panes":[]}');
  assert.equal((await put(env, 'not json')).status, 400);
  assert.equal((await put(env, 'null')).status, 400);
  assert.equal((await put(env, `{"panes":["${'x'.repeat(256 * 1024)}"]}`)).status, 413);
  assert.deepEqual((await (await call(env, '/api/dashboard', { headers: reader })).json()).panes, []);
});
