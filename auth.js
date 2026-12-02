// Optional Google sign-in. We keep a keyed hash of the Google account id, never a name or email.
import { createHmac, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

const DAY = 86_400_000;
let keys = { at: 0, list: [] };

async function googleKeys(fetcher) {
  if (Date.now() - keys.at > 3_600_000) {
    const r = await fetcher('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('Google keys unavailable');
    keys = { at: Date.now(), list: (await r.json()).keys };
  }
  return keys.list;
}

export async function googleAccount(idToken, clientId, fetcher = fetch) {
  const [h, p, s] = String(idToken).split('.');
  const part = (x) => JSON.parse(Buffer.from(x ?? '', 'base64url'));
  const head = part(h);
  const jwk = (await googleKeys(fetcher)).find((k) => k.kid === head.kid);
  if (head.alg !== 'RS256' || !jwk) throw new Error('Unknown signing key');
  if (!verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s ?? '', 'base64url'))) throw new Error('Bad signature');
  const c = part(p);
  if (c.aud !== clientId) throw new Error('Wrong audience');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss)) throw new Error('Wrong issuer');
  if (!(c.exp * 1000 > Date.now())) throw new Error('Expired');
  return c.sub;
}

const mac = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url');
export function makeSession(secret, sub, now = Date.now()) {
  const body = `${mac(secret, `account:${sub}`).slice(0, 22)}.${now + 30 * DAY}`;
  return `${body}.${mac(secret, `session:${body}`)}`;
}
export function readSession(secret, cookie, now = Date.now()) {
  const [id, exp, sig] = String(cookie ?? '').split('.');
  const want = Buffer.from(mac(secret, `session:${id}.${exp}`));
  const got = Buffer.from(sig ?? '');
  return want.length === got.length && timingSafeEqual(want, got) && Number(exp) > now ? id : null;
}
