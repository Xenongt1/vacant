// Where events live. Redis when its env vars are set (Vercel), SQLite otherwise.
// Every event is kept, so a pilot builds a history for the busy-times model.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...cmd) {
  const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(8000) });
  const b = await r.json();
  if (!r.ok || b.error) throw new Error(`Redis: ${b.error ?? r.status}`);
  return b.result;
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
  if (url && token) {
    return {
      add: (e) => redis('ZADD', 'vacant:events', e.at, JSON.stringify({ ...e, id: randomUUID() })),
      since: async (t) => (await redis('ZRANGEBYSCORE', 'vacant:events', `(${t}`, '+inf')).map((s) => JSON.parse(s)),
    };
  }
  // A serverless disk is wiped without warning, so fail loudly instead of losing check-ins.
  if (process.env.VERCEL) throw new Error('No Redis configured');
  return sqlite();
}
