const MAX_BODY = 256 * 1024;
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

const text = (status, body, headers = {}) => new Response(body, { status, headers: { ...HEADERS, ...headers } });

// Comparing digests keeps the comparison time independent of the secret.
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].join();
}

async function authorized(given, secret) {
  if (!secret || !given) return false; // An unset secret must never open the door.
  return await digest(given) === await digest(secret);
}

// Phones capitalize the user name and paste passwords with a trailing newline, so only the trimmed password counts.
function basicPassword(header) {
  try { return atob(header.replace(/^Basic /i, '')).match(/^[^:]*:(.*)$/s)?.[1].trim(); } catch { return undefined; }
}

function isDashboard(body) {
  try { return Array.isArray(JSON.parse(body)?.panes); } catch { return false; }
}

// The page draws one dashboard, so every computer's panes join it under the computer's name.
function merge(rows) {
  const newest = rows.reduce((a, b) => (a.received_at > b.received_at ? a : b));
  return {
    ...JSON.parse(newest.body),
    received_at: newest.received_at,
    sources: rows.map(({ name, received_at }) => ({ name, received_at })),
    panes: rows.flatMap(({ name, body }) =>
      JSON.parse(body).panes.map(pane => ({ ...pane, display: `${pane.display} · ${name}` }))),
  };
}

export async function handle(request, env, page) {
  const { pathname } = new URL(request.url);
  const header = request.headers.get('Authorization') ?? '';

  const name = pathname.match(/^\/api\/dashboard\/([a-z0-9-]{1,32})$/)?.[1];
  if (request.method === 'PUT' && name) {
    if (!await authorized(header.match(/^Bearer (.+)$/)?.[1], env.WRITE_TOKEN)) return text(401, 'unauthorized');
    const body = await request.text();
    if (body.length > MAX_BODY) return text(413, 'too large');
    if (!isDashboard(body)) return text(400, 'not a dashboard');
    await env.DB.prepare(
      'INSERT INTO latest (name, body, received_at) VALUES (?1, ?2, ?3) ON CONFLICT (name) DO UPDATE SET body = ?2, received_at = ?3',
    ).bind(name, body, new Date().toISOString()).run();
    return text(204, null);
  }

  if (!await authorized(basicPassword(header), env.READ_PASSWORD)) {
    return text(401, 'unauthorized', { 'WWW-Authenticate': 'Basic realm="agentmeter"' });
  }
  if (request.method !== 'GET') return text(405, 'method not allowed');
  if (pathname === '/') return text(200, page, { 'Content-Type': 'text/html; charset=utf-8' });
  if (pathname === '/api/dashboard') {
    const { results } = await env.DB.prepare('SELECT name, body, received_at FROM latest ORDER BY name').all();
    if (!results.length) return text(404, 'nothing received yet');
    return Response.json(merge(results), { headers: HEADERS });
  }
  return text(404, 'not found');
}
