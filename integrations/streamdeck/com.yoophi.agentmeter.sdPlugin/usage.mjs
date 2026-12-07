export const BASE_URL = 'http://127.0.0.1:9999';
export const POLL_MS = 30_000;

const escape = (text) => String(text).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[c]);

const weeklyAllModels = title => /week.*all models/i.test(title);

export const ACTIONS = {
  'com.yoophi.agentmeter.codex': { provider: 'codex', heading: 'CODEX' },
  'com.yoophi.agentmeter.codex-personal-1w': { provider: 'codex-personal', heading: 'CODEX / P', label: '1W', matches: weeklyAllModels },
  'com.yoophi.agentmeter.claude-5h': { provider: 'claude', heading: 'CLAUDE', label: '5H', matches: title => /session/i.test(title) },
  'com.yoophi.agentmeter.claude-1w': { provider: 'claude', heading: 'CLAUDE', label: '1W', matches: weeklyAllModels },
  'com.yoophi.agentmeter.claude-fable-1w': { provider: 'claude', heading: 'CLAUDE', label: 'FABLE 1W', matches: title => /week.*fable/i.test(title) },
};

export function readUsage(dashboard, spec) {
  const source = dashboard.panes?.find(p => p.name === spec.provider);
  if (!source) throw new Error(`NO ${spec.heading.toUpperCase()}`);
  const pane = spec.matches ? { ...source, meters: source.meters?.filter(m => spec.matches(m.title)) } : source;
  if (!pane.meters?.length) throw new Error(pane.error ? 'FETCH ERROR' : 'NO DATA');
  if (pane.meters.some(m => typeof m.used_percent !== 'number' || !Number.isFinite(m.used_percent))) {
    throw new Error('BAD DATA');
  }
  return pane;
}

export const readCodex = dashboard => readUsage(dashboard, ACTIONS['com.yoophi.agentmeter.codex']);

function windowLabel(meter) {
  if (/week/i.test(meter.title)) return '1W';
  if (/session|5.hour/i.test(meter.title)) return '5H';
  return meter.title.slice(0, 10).toUpperCase();
}

function elapsedPercent(meter, now) {
  const start = meter.window?.started_at;
  const end = meter.window?.resets_at;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return Math.max(0, Math.min(100, (now / 1000 - start) / (end - start) * 100));
}

export function renderKey(pane, { error = '', now = Date.now(), heading = 'CODEX', label } = {}) {
  const meters = pane?.meters?.slice(0, 2) ?? [];
  const status = error || (pane?.error ? 'FETCH ERROR' : pane?.source === 'cache' ? 'CACHE' : '');
  const text = (x, y, size, value, color = '#eef3f8', anchor = 'middle') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${escape(value)}</text>`;
  const meterSvg = meters.map((meter, i) => {
    const used = Math.max(0, Math.min(100, meter.used_percent));
    const color = status ? '#a4aab5' : used >= 90 ? '#f47777' : used >= 70 ? '#edc56b' : '#67deb3';
    const single = meters.length === 1;
    const elapsed = elapsedPercent(meter, now);
    if (single) {
      const bar = (y, percent, fill, kind) => `<rect x="14" y="${y}" width="116" height="8" rx="4" fill="#2a3545"/>`
        + (percent === null ? '' : `<rect data-kind="${kind}" x="14" y="${y}" width="${116 * percent / 100}" height="8" rx="4" fill="${fill}"/>`);
      return text(14, 42, 15, label || windowLabel(meter), '#a4b4c7', 'start')
        + text(72, 80, 42, `${Math.round(used)}%`, color)
        + bar(96, used, color, 'usage')
        + bar(111, elapsed, '#7fa9df', 'elapsed');
    }
    const y = single ? 44 : 42 + i * 40;
    return text(14, y, 15, label || windowLabel(meter), '#a4b4c7', 'start')
      + text(single ? 72 : 130, single ? 83 : y + 1, single ? 42 : 26, `${Math.round(used)}%`, color, single ? 'middle' : 'end')
      + `<rect x="14" y="${single ? 104 : y + 14}" width="116" height="7" rx="4" fill="#2a3545"/>`
      + `<rect data-kind="usage" x="14" y="${single ? 104 : y + 14}" width="${116 * used / 100}" height="7" rx="4" fill="${color}"/>`;
  }).join('');
  const empty = !meters.length ? text(72, 78, 17, status || 'CONNECTING', '#edc56b') : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><title>${escape(status || 'AGENTMETER')}</title><rect width="144" height="144" rx="16" fill="#101923"/><g font-family="Arial,Helvetica,sans-serif" font-weight="600">${text(72, 23, 18, heading)}${meterSvg}${empty}</g></svg>`;
}

export function startPlugin(socket, registration, { fetchImpl = fetch, pollMs = POLL_MS } = {}) {
  const contexts = new Map();
  let pending = false;
  const send = message => {
    if (socket.readyState === 1) socket.send(JSON.stringify(message));
  };
  const paint = () => {
    for (const [context, state] of contexts) {
      const image = `data:image/svg+xml;base64,${Buffer.from(renderKey(state.pane, { ...state.spec, error: state.error })).toString('base64')}`;
      send({ event: 'setImage', context, payload: { image, target: 0 } });
    }
  };
  const refresh = async () => {
    if (pending || contexts.size === 0) return;
    pending = true;
    try {
      const response = await fetchImpl(`${BASE_URL}/api/dashboard`, {
        signal: AbortSignal.timeout(5000), cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const dashboard = await response.json();
      for (const state of contexts.values()) {
        try {
          state.pane = readUsage(dashboard, state.spec);
          state.error = '';
        } catch (cause) {
          state.error = ['NO CODEX', 'NO CODEX / P', 'NO CLAUDE', 'NO DATA', 'FETCH ERROR', 'BAD DATA'].includes(cause.message) ? cause.message : 'BAD DATA';
        }
      }
    } catch {
      for (const state of contexts.values()) state.error = 'OFFLINE';
    }
    pending = false;
    paint();
  };
  socket.addEventListener('open', () => send(registration));
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.event === 'willAppear') {
      const spec = ACTIONS[message.action ?? 'com.yoophi.agentmeter.codex'];
      if (!spec) return;
      contexts.set(message.context, { spec, pane: undefined, error: '' });
      paint();
      void refresh();
    } else if (message.event === 'willDisappear') {
      contexts.delete(message.context);
    } else if (message.event === 'keyUp') {
      send({ event: 'openUrl', payload: { url: BASE_URL } });
      void refresh();
    } else if (message.event === 'systemDidWakeUp') {
      void refresh();
    }
  });
  const timer = setInterval(() => void refresh(), pollMs);
  const stop = () => clearInterval(timer);
  socket.addEventListener('close', stop);
  return { stop, refresh };
}
