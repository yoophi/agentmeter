import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { ACTIONS, readUsage, readCodex, renderKey, startPlugin } from './com.yoophi.agentmeter.sdPlugin/usage.mjs';

function assertBar(svg, percent, kind = 'usage') {
  const match = svg.match(new RegExp(`<rect data-kind="${kind}"[^>]*width="([^"]+)"`));
  assert.ok(match, `${kind} bar is visible`);
  assert.ok(Math.abs(Number(match[1]) / 116 * 100 - percent) < 0.001);
  assert.doesNotMatch(svg, /<text[^>]*>[^<]*(?:USED|TIME)/);
  for (const match of svg.matchAll(/<text[^>]* y="(\d+)"/g)) assert.ok(Number(match[1]) <= 110, 'no text below chart');
}

const pane = {
  name: 'codex', source: 'live', error: null,
  meters: [{ title: 'Current week (all models)', used_percent: 4, window: { started_at: 1792290289, resets_at: 1792895089 } }],
};

test('DiskMeter shows root usage; separate servers fail and recover independently', async () => {
  const spec = ACTIONS['com.yoophi.agentmeter.disk'];
  const dashboard = { panes: [{ path: '/external', used_percent: 10, available: 1e12 },
    { path: '/', display: '/', used_percent: 91.08, available: 44.1e9, error: null }] };
  const svg = renderKey(readUsage(dashboard, spec), spec);
  assert.match(svg, /DISKMETER/);
  assertBar(svg, 91.08);
  assert.doesNotMatch(svg, /44.1 GB free/);
  assert.match(svg, /#f47777/);
  assert.doesNotMatch(svg, /Reset/);
  assert.throws(() => readUsage({ panes: [] }, spec), /NO DATA/);
  assert.throws(() => readUsage({ panes: [{ path: '/', used_percent: null, available: 0 }] }, spec), /BAD DATA/);
  class Socket extends EventTarget {
    readyState = 1;
    images = new Map();
    urls = [];
    send(data) {
      const m = JSON.parse(data);
      if (m.event === 'setImage') this.images.set(m.context, Buffer.from(m.payload.image.split(',')[1], 'base64').toString());
      if (m.event === 'openUrl') this.urls.push(m.payload.url);
    }
    message(m) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(m) })); }
  }
  const socket = new Socket();
  let diskOffline = false;
  let agentOffline = false;
  const plugin = startPlugin(socket, {}, { fetchImpl: async url => {
    if (url === 'http://127.0.0.1:9998/api/dashboard') {
      if (diskOffline) throw new Error('disk offline');
      return { ok: true, json: async () => dashboard };
    }
    assert.equal(url, 'http://127.0.0.1:9999/api/dashboard');
    if (agentOffline) throw new Error('agent offline');
    return { ok: true, json: async () => ({ panes: [pane] }) };
  } });
  try {
    socket.message({ event: 'willAppear', action: 'com.yoophi.agentmeter.disk', context: 'disk' });
    socket.message({ event: 'willAppear', action: 'com.yoophi.agentmeter.codex', context: 'codex' });
    await setImmediate();
    await plugin.refresh();
    assertBar(socket.images.get('disk'), 91.08);
    assertBar(socket.images.get('codex'), 4);
    diskOffline = true;
    await plugin.refresh();
    assert.match(socket.images.get('disk'), /OFFLINE/);
    assert.doesNotMatch(socket.images.get('codex'), /OFFLINE/);
    diskOffline = false;
    agentOffline = true;
    await plugin.refresh();
    assert.doesNotMatch(socket.images.get('disk'), /OFFLINE/);
    assert.match(socket.images.get('codex'), /OFFLINE/);
    socket.message({ event: 'keyUp', context: 'disk' });
    assert.equal(socket.urls.at(-1), 'http://127.0.0.1:9998');
    await setImmediate();
  } finally { plugin.stop(); }
});

test('Claude windows stay distinct across ordering, missing Fable, and another provider', async () => {
  const claude = { name: 'claude', source: 'live', error: null, meters: [
    { title: 'Current week (Fable)', used_percent: 99 },
    { title: 'Current session', used_percent: 9 },
    { title: 'Current week (all models)', used_percent: 65 },
  ] };
  const dashboard = { panes: [pane, claude] };
  const specs = ['claude-5h', 'claude-1w', 'claude-fable-1w'].map(id => ACTIONS[`com.yoophi.agentmeter.${id}`]);
  for (const [i, expected] of [9, 65, 99].entries()) {
    const selected = readUsage(dashboard, specs[i]);
    assert.equal(selected.meters.length, 1);
    assert.equal(selected.meters[0].used_percent, expected);
    const svg = renderKey(selected, specs[i]);
    assert.match(svg, /CLAUDE/);
    assert.ok(svg.includes(`>${specs[i].label}<`));
    assertBar(svg, expected);
  }
  class Socket extends EventTarget {
    readyState = 1;
    images = new Map();
    send(data) {
      const message = JSON.parse(data);
      if (message.event === 'setImage') this.images.set(message.context, Buffer.from(message.payload.image.split(',')[1], 'base64').toString());
    }
    appear(action, context) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ event: 'willAppear', action, context }) })); }
  }
  const socket = new Socket();
  let calls = 0;
  const plugin = startPlugin(socket, {}, { fetchImpl: async () => {
    calls++;
    return { ok: true, json: async () => dashboard };
  } });
  try {
    for (const [action, spec] of Object.entries(ACTIONS)) if (!spec.disk) socket.appear(action, action);
    await setImmediate();
    assert.equal(calls, 1);
    assertBar(socket.images.get('com.yoophi.agentmeter.codex'), 4);
    assertBar(socket.images.get('com.yoophi.agentmeter.claude-fable-1w'), 99);
    assert.match(socket.images.get('com.yoophi.agentmeter.claude-fable-1w'), /#f47777/);
    claude.meters = claude.meters.filter(m => !m.title.includes('Fable'));
    await plugin.refresh();
    assert.match(socket.images.get('com.yoophi.agentmeter.claude-fable-1w'), /NO DATA/);
    assertBar(socket.images.get('com.yoophi.agentmeter.claude-1w'), 65);
    assert.doesNotMatch(socket.images.get('com.yoophi.agentmeter.claude-1w'), /NO DATA/);
  } finally { plugin.stop(); }
});

test('uses only Codex data, rejects missing or invalid usage', () => {
  assert.equal(readCodex({ panes: [{ name: 'claude' }, pane] }), pane);
  assert.throws(() => readCodex({ panes: [] }), /NO CODEX/);
  assert.throws(() => readCodex({ panes: [{ ...pane, meters: [], error: 'failed' }] }), /FETCH ERROR/);
  assert.throws(() => readCodex({ panes: [{ ...pane, meters: [{ used_percent: null }] }] }), /BAD DATA/);
});

test('single and dual windows, thresholds, cache and stale values are explicit', () => {
  const svg = renderKey(pane, { now: 1792375089000 });
  assertBar(svg, 4);
  assert.match(svg, />1W</);
  assert.doesNotMatch(svg, /left/);
  const dual = renderKey({ ...pane, meters: [{ title: 'Current session', used_percent: 95 }, ...pane.meters] });
  assert.match(dual, /5H/);
  assert.match(dual, /#f47777/);
  assert.match(renderKey({ ...pane, source: 'cache' }), /CACHE/);
  const stale = renderKey(pane, { error: 'OFFLINE' });
  assertBar(stale, 4);
  assert.match(stale, /OFFLINE/);
  assert.doesNotMatch(stale, /#67deb3/);
  assert.match(renderKey(undefined, { error: 'OFFLINE' }), /OFFLINE/);
});

test('elapsed time uses the actual window and remains visible with stale usage', () => {
  const meter = { title: 'Current session', used_percent: 65, window: { started_at: 1000, resets_at: 19000 } };
  const data = { ...pane, meters: [meter] };
  const halfway = renderKey(data, { now: 10000 * 1000 });
  assert.match(halfway, /font-size="42"[^>]*>65%</);
  assert.equal((halfway.match(/<text[^>]*>[^<]*%/g) || []).length, 1);
  assertBar(halfway, 50, 'elapsed');
  assert.doesNotMatch(halfway, /left/);
  assert.match(halfway, /width="58" height="8" rx="4" fill="#7fa9df"/);
  const failed = renderKey(data, { now: 10000 * 1000, error: 'FETCH ERROR' });
  assert.match(failed, /FETCH ERROR/);
  assert.doesNotMatch(failed, /left/);
  assertBar(renderKey(data, { now: 0 }), 0, 'elapsed');
  const expired = renderKey(data, { now: 20000 * 1000 });
  assertBar(expired, 100, 'elapsed');
  assert.doesNotMatch(expired, /RESET DUE/);
  const unknown = renderKey({ ...pane, meters: [{ ...meter, window: { started_at: 1000, resets_at: 1000 } }] });
  assert.doesNotMatch(unknown, /data-kind="elapsed"/);
  assert.doesNotMatch(unknown, /NaN/);
});

test('registration, fetch, offline recovery, open URL and hidden key lifecycle', async () => {
  class Socket extends EventTarget {
    readyState = 1;
    sent = [];
    send(data) { this.sent.push(JSON.parse(data)); }
    message(data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
  }
  const socket = new Socket();
  let failed = false;
  let calls = 0;
  const plugin = startPlugin(socket, { event: 'registerPlugin', uuid: 'test' }, {
    fetchImpl: async url => {
      assert.equal(url, 'http://127.0.0.1:9999/api/dashboard');
      calls++;
      if (failed) throw new Error('connection refused');
      return { ok: true, json: async () => ({ panes: [pane] }) };
    },
  });
  try {
    socket.dispatchEvent(new Event('open'));
    assert.equal(socket.sent[0].event, 'registerPlugin');
    socket.message({ event: 'willAppear', context: 'key' });
    await setImmediate();
    const lastSvg = () => Buffer.from(socket.sent.filter(m => m.event === 'setImage').at(-1).payload.image.split(',')[1], 'base64').toString();
    assertBar(lastSvg(), 4);
    failed = true;
    await plugin.refresh();
    assert.match(lastSvg(), /OFFLINE/);
    failed = false;
    await plugin.refresh();
    assert.doesNotMatch(lastSvg(), /OFFLINE/);
    socket.message({ event: 'keyUp', context: 'key' });
    assert.equal(socket.sent.find(m => m.event === 'openUrl').payload.url, 'http://127.0.0.1:9999');
    await setImmediate();
    socket.message({ event: 'willDisappear', context: 'key' });
    const before = calls;
    await plugin.refresh();
    assert.equal(calls, before);
  } finally { plugin.stop(); }
});
