// Pure status engine. The newest evidence wins, and evidence expires.
// Ghana is UTC+0 all year, so UTC is campus time.
export const MIN = 60_000;
export const SEEN_EMPTY_TTL = 20 * MIN;
export const SEEN_FULL_TTL = 45 * MIN;
export const HEADING_TTL = 8 * MIN;
export const MAX_STAY = 120;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const at = (now, hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m);
};

// Reports from signed-in people who may not be at the door. Shown as a hint only.
export function crowdHint(events, now) {
  const latest = new Map();
  for (const e of events) if (e.type.startsWith('crowd-')) latest.set(e.device, e);
  const fresh = [...latest.values()].filter((e) => now - e.at < SEEN_EMPTY_TTL).sort((a, b) => b.at - a.at);
  if (!fresh.length) return null;
  const votes = (t) => fresh.filter((e) => e.type === t).length;
  const top = fresh.reduce((best, e) => (votes(e.type) > votes(best.type) ? e : best));
  return { level: top.type.slice(6), count: votes(top.type), at: top.at };
}

export function classesToday(classes, now) {
  const day = DAYS[new Date(now).getUTCDay()];
  const date = new Date(now).toISOString().slice(0, 10);
  return classes
    .filter((c) => c.day === day || c.day === date)
    .map((c) => ({ title: c.title, start: at(now, c.start), end: at(now, c.end), approx: c.approx === 'yes' }))
    .sort((a, b) => a.start - b.start);
}

// events: {type: 'in'|'out'|'empty'|'full'|'heading', device, at, until, share}, oldest first
export function roomStatus(classes, events, now) {
  const today = classesToday(classes, now);
  const current = today.find((c) => c.start <= now && now < c.end);
  const next = today.find((c) => c.start > now);
  const freeUntil = next?.start ?? null;

  const stays = new Map();
  const heading = new Map();
  let seen = null;
  let ended = null;
  for (const e of events) {
    if (e.type === 'heading') heading.set(e.device, e.at);
    if (e.type === 'in') { stays.set(e.device, e); heading.delete(e.device); seen = null; }
    if (e.type === 'out' && stays.delete(e.device)) {
      for (const [d, s] of stays) if (s.until <= e.at) stays.delete(d);
      if (stays.size === 0) seen = { type: 'empty', at: e.at };
    }
    if (e.type === 'empty') { stays.clear(); seen = e; }
    if (e.type === 'full') seen = e;
  }
  for (const [d, s] of stays) {
    if (s.until <= now) { ended = Math.max(ended ?? 0, s.until); stays.delete(d); }
  }
  const coming = [...heading.values()].filter((t) => now - t < HEADING_TTL).length;
  const out = (state, reason, extra = {}) => ({ state, reason, freeUntil, nextTitle: next?.title ?? null, heading: coming, crowd: crowdHint(events, now), ...extra });

  if (seen?.type === 'full' && now - seen.at < SEEN_FULL_TTL) return out('busy', 'seen-full', { seenAt: seen.at });
  if (stays.size) {
    const all = [...stays.values()];
    const until = Math.max(...all.map((s) => s.until));
    const since = Math.max(...all.map((s) => s.at));
    const shared = all.every((s) => s.share);
    return out(shared ? 'shared' : 'busy', 'checked-in', { until, seenAt: since, groups: all.length });
  }
  // Someone at the door saying "empty" during a class means the class is not happening.
  const seenEmpty = seen?.type === 'empty' && now - seen.at < SEEN_EMPTY_TTL;
  if (current && !(seenEmpty && seen.at >= current.start)) {
    return out('busy', 'class', { until: current.end, title: current.title, approx: current.approx });
  }
  if (seenEmpty) return out('free', 'seen-empty', { seenAt: seen.at });
  // An expired check-in does not prove the room emptied, so it only ever becomes "unchecked".
  return out('unchecked', 'no-evidence', { lastSeen: Math.max(seen?.at ?? 0, ended ?? 0) || null });
}
