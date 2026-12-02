import http from 'node:http';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { googleAccount, makeSession, readSession } from './auth.js';
import { geminiKey, matchRooms } from './gemini.js';
import { openStore } from './store.js';
import { roomStatus, MIN, MAX_STAY } from './status.js';

const root = import.meta.dirname;
const DEMO = process.env.DEMO === '1';

export function readCsv(name) {
  const [head, ...rows] = readFileSync(join(root, 'data', name), 'utf8').trim().split(/\r?\n/);
  const keys = head.split(',');
  return rows.filter(Boolean).map((r) => {
    const v = r.split(',');
    return Object.fromEntries(keys.map((k, i) => [k, (v[i] ?? '').trim()]));
  });
}

function loadSecret() {
  if (process.env.ROOM_SECRET) return process.env.ROOM_SECRET;
  const f = join(root, 'data', 'secret');
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
  return readFileSync(f, 'utf8');
}
const secret = loadSecret();
export const roomToken = (id) => createHmac('sha256', secret).update(id).digest('base64url').slice(0, 16);
const tokenOk = (id, t) => {
  const a = Buffer.from(roomToken(id));
  const b = Buffer.from(String(t ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};

const rooms = readCsv('rooms.csv');
const timetable = readCsv('timetable.csv');
let opened;
const store = () => (opened ??= openStore());

async function snapshot(now = Date.now()) {
  // Without the database the schedule still works, and the page says check-ins are offline.
  let events = [];
  let live = true;
  try {
    events = await (await store()).since(now - 6 * 60 * MIN);
  } catch (e) {
    console.error('Store unavailable:', e.message);
    live = false;
  }
  const byRoom = Object.groupBy(events, (e) => e.room);
  return {
    now,
    demo: DEMO,
    live,
    ai: Boolean(geminiKey()),
    googleClient: process.env.GOOGLE_CLIENT_ID || null,
    rooms: rooms.map((r) => ({
      id: r.id, name: r.name, building: r.building, kind: r.kind,
      seats: Number(r.seats) || null, sample: r.sample === 'yes',
      ...roomStatus(timetable.filter((c) => c.room_id === r.id), byRoom[r.id] ?? [], now),
    })),
  };
}

// Generous, because a whole campus can share one address.
// Per minute, per server instance. Generous, because a whole campus can share one address.
let hits = new Map();
let asks = 0;
let windowStart = 0;
const tooMany = (req) => {
  if (Date.now() - windowStart > MIN) { hits = new Map(); asks = 0; windowStart = Date.now(); }
  const ip = req.headers[process.env.VERCEL ? 'x-real-ip' : 'cf-connecting-ip'] ?? req.socket.remoteAddress;
  hits.set(ip, (hits.get(ip) ?? 0) + 1);
  return hits.get(ip) > 120;
};

if (DEMO) {
  const t = Date.now();
  const seed = async (room, type, ago, stay = 0, share = 0) =>
    (await store()).add({ room, device: randomUUID(), type, at: t - ago * MIN, until: stay ? t + stay * MIN : null, share });
  await seed('lib-301', 'in', 25, 50);
  await seed('lib-302', 'empty', 4);
  await seed('jackson-hall-115', 'in', 12, 70, 1);
  await seed('jackson-hall-116', 'empty', 11);
  await seed('jackson-lab-221', 'full', 8);
  await seed('jackson-hall-116', 'heading', 2);
}

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function readText(req, limit) {
  let s = '';
  for await (const chunk of req) {
    s += chunk;
    if (s.length > limit) throw new Error('too large');
  }
  return s;
}
const readBody = async (req) => JSON.parse((await readText(req, 2000)) || '{}');

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const account = readSession(secret, /(?:^|; )session=([\w.-]+)/.exec(req.headers.cookie ?? '')?.[1]);
  const session = (value, age) => res.appendHeader('set-cookie', `session=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${process.env.VERCEL ? '; Secure' : ''}`);
  let device = /(?:^|; )device=([\w-]{36})/.exec(req.headers.cookie ?? '')?.[1];
  if (!device) {
    device = randomUUID();
    res.appendHeader('set-cookie', `device=${device}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`);
  }

  if (req.method === 'POST' && url.pathname === '/api/signin') {
    if (tooMany(req)) return json(res, 429, { error: 'Too many tries, wait a minute' });
    try {
      const { credential } = JSON.parse(await readText(req, 8000));
      if (!process.env.GOOGLE_CLIENT_ID) throw new Error('Sign-in is not set up');
      session(makeSession(secret, await googleAccount(credential, process.env.GOOGLE_CLIENT_ID)), 2592000);
      return json(res, 200, { ok: true });
    } catch (e) {
      console.error('Sign-in:', e.message);
      return json(res, 401, { error: 'Google sign-in did not work, try again' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/signout') {
    session('', 0);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname === '/api/event') {
    if (tooMany(req)) return json(res, 429, { error: 'Too many updates, try again in a minute' });
    let b;
    try { b = await readBody(req); } catch { return json(res, 400, { error: 'Bad request' }); }
    const room = rooms.find((r) => r.id === b?.room);
    if (!room || !['in', 'out', 'empty', 'full', 'heading', 'crowd-empty', 'crowd-some', 'crowd-full'].includes(b.type)) return json(res, 400, { error: 'Bad request' });
    const crowd = b.type.startsWith('crowd-');
    if (crowd && !account) return json(res, 401, { error: 'Sign in first' });
    // Everything that changes a room's status must come from the code on its door.
    if (b.type !== 'heading' && !crowd && !tokenOk(room.id, b.token)) return json(res, 403, { error: 'Scan the code on the door first' });
    const now = Date.now();
    let until = null;
    if (b.type === 'in') {
      const mins = Math.min(MAX_STAY, Math.max(15, Number(b.minutes) || 60));
      const { freeUntil } = roomStatus(timetable.filter((c) => c.room_id === room.id), [], now);
      until = Math.min(now + mins * MIN, freeUntil ?? Infinity);
    }
    try {
      await (await store()).add({ room: room.id, device: crowd ? account : device, type: b.type, at: now, until, share: b.share ? 1 : 0 });
    } catch (e) {
      console.error('Store unavailable:', e.message);
      return json(res, 503, { error: 'Check-ins are offline right now, nothing was saved' });
    }
    return json(res, 200, { ok: true, until });
  }
  if (req.method === 'POST' && url.pathname === '/api/ask') {
    if (tooMany(req) || ++asks > 30) return json(res, 429, { error: 'Search is busy, use the filters for now' });
    let q;
    try { q = String((await readBody(req)).q ?? '').trim().slice(0, 200); } catch { q = ''; }
    if (!q || !geminiKey()) return json(res, 400, { error: 'Search is not available' });
    try {
      return json(res, 200, await matchRooms(q, await snapshot()));
    } catch (e) {
      console.error(e.message);
      return json(res, 500, { error: 'Search did not answer, use the filters for now' });
    }
  }
  if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed' });
  if (url.pathname === '/api/rooms') return json(res, 200, { ...(await snapshot()), signedIn: Boolean(account) });
  // Opens the home page only. Door codes are never served by the site.
  if (url.pathname === '/qr.svg' && /^[\w.-]+(:\d+)?$/.test(req.headers.host ?? '')) {
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    res.writeHead(200, { 'content-type': 'image/svg+xml' });
    return res.end(await QRCode.toString(`${proto}://${req.headers.host}/`, { type: 'svg', margin: 0 }));
  }
  const file = url.pathname === '/' || url.pathname.startsWith('/r/') ? 'index.html' : url.pathname.slice(1);
  if (!/^[\w-]+\.(html|css|js|woff2|svg|jpg)$/.test(file) || !existsSync(join(root, 'public', file))) return json(res, 404, { error: 'Not found' });
  res.writeHead(200, { 'content-type': types[extname(file)], 'referrer-policy': 'strict-origin' });
  res.end(readFileSync(join(root, 'public', file)));
}
export const handler = (req, res) => handle(req, res).catch((e) => {
  console.error(e.message);
  if (!res.headersSent) json(res, 500, { error: 'Something went wrong, try again' });
});
export const server = http.createServer(handler);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT || 4173;
  server.listen(port, '127.0.0.1', () => {
    console.log(`Vacant on http://localhost:${port}`);
    if (DEMO) console.log(`Door code for 302: http://localhost:${port}/r/lib-302?t=${roomToken('lib-302')}`);
  });
}
