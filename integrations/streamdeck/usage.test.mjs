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

test('CODEX / P selects only the personal all-model weekly meter', () => {
  const spec = ACTIONS['com.yoophi.agentmeter.codex-personal-1w'];
  const personal = { ...pane, name: 'codex-personal', meters: [
    { title: 'Current session', used_percent: 53 },
    { title: 'Current week (Spark)', used_percent: 98 },
    { title: 'Current week (all models)', used_percent: 17 },
  ] };
  const dashboard = { panes: [pane, personal] };
  const svg = renderKey(readUsage(dashboard, spec), spec);
  assert.match(svg, />CODEX \/ P</);
  assert.match(svg, />17%</);
  assertBar(svg, 17);
  personal.meters.pop();
  assert.throws(() => readUsage(dashboard, spec), /NO DATA/);
  assert.throws(() => readUsage({ panes: [pane] }, spec), /NO CODEX \/ P/);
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
    for (const action of Object.keys(ACTIONS)) socket.appear(action, action);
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
