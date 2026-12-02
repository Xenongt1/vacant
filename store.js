// Where events live: Firebase Realtime Database or Redis when configured, SQLite otherwise.
// Every event is kept, so a pilot builds a history for the busy-times model.
import { createSign, randomUUID } from 'node:crypto';
import { join } from 'node:path';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...cmd) {
  const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(8000) });
  const b = await r.json();
  if (!r.ok || b.error) throw new Error(`Redis: ${b.error ?? r.status}`);
  return b.result;
}

// Signs in as the Firebase service account, so the database rules can stay fully locked.
export function firebase(dbUrl, account, fetcher = fetch) {
  let token;
  let expires = 0;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  async function auth() {
    if (Date.now() < expires) return token;
    const now = Math.floor(Date.now() / 1000);
    const aud = 'https://oauth2.googleapis.com/token';
    const scope = 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email';
    const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: account.client_email, scope, aud, iat: now, exp: now + 3600 })}`;
    const assertion = `${head}.${createSign('RSA-SHA256').update(head).sign(account.private_key, 'base64url')}`;
    const r = await fetcher(aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }), signal: AbortSignal.timeout(8000) });
    const b = await r.json();
    if (!r.ok) throw new Error(`Google sign-in: ${b.error_description ?? b.error}`);
    token = b.access_token;
    expires = Date.now() + (b.expires_in - 120) * 1000;
    return token;
  }
  async function call(path, init = {}) {
    const r = await fetcher(dbUrl.replace(/\/$/, '') + path, { ...init, headers: { authorization: `Bearer ${await auth()}` }, signal: AbortSignal.timeout(8000) });
    const b = await r.json();
    if (!r.ok) throw new Error(`Firebase: ${b?.error ?? r.status}`);
    return b;
  }
  return {
    // Keys start with a 13 digit time, so ordering by key is ordering by time and needs no index.
    add: (e) => call(`/events/${e.at}-${randomUUID()}.json`, { method: 'PUT', body: JSON.stringify(e) }),
    since: async (t) => Object.entries((await call(`/events.json?orderBy=${encodeURIComponent('"$key"')}&startAt=${encodeURIComponent(`"${t + 1}"`)}`)) ?? {})
      .sort(([a], [b]) => (a < b ? -1 : 1)).map(([, e]) => e),
  };
}

async function sqlite() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.DB_FILE || join(import.meta.dirname, 'data', 'vacant.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, room TEXT, device TEXT, type TEXT, at INTEGER, until INTEGER, share INTEGER);
    CREATE INDEX IF NOT EXISTS events_at ON events(at)`);
  const insert = db.prepare('INSERT INTO events (room, device, type, at, until, share) VALUES (?,?,?,?,?,?)');
  const recent = db.prepare('SELECT * FROM events WHERE at > ? ORDER BY at, id');
  return {
    add: async (e) => { insert.run(e.room, e.device, e.type, e.at, e.until, e.share); },
    since: async (t) => recent.all(t),
  };
}

export async function openStore() {
  const { FIREBASE_DB_URL: db, FIREBASE_SERVICE_ACCOUNT: account } = process.env;
  if (db && account) return firebase(db, JSON.parse(account));
  if (url && token) {
    return {
      add: (e) => redis('ZADD', 'vacant:events', e.at, JSON.stringify({ ...e, id: randomUUID() })),
      since: async (t) => (await redis('ZRANGEBYSCORE', 'vacant:events', `(${t}`, '+inf')).map((s) => JSON.parse(s)),
    };
  }
  // A serverless disk is wiped without warning, so fail loudly instead of losing check-ins.
  if (process.env.VERCEL) throw new Error('No database configured');
  return sqlite();
}
