import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { firebase } from '../store.js';

test('firebase store signs in once, writes by time and reads back in order', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const db = {};
  let signIns = 0;
  const fake = async (url, init) => {
    const ok = (b) => ({ ok: true, json: async () => b });
    if (url.includes('oauth2')) { signIns++; return ok({ access_token: 'tok', expires_in: 3600 }); }
    assert.equal(init.headers.authorization, 'Bearer tok');
    const u = new URL(url);
    if (init.method === 'PUT') { db[u.pathname.slice(8, -5)] = JSON.parse(init.body); return ok({}); }
    assert.equal(u.searchParams.get('orderBy'), '"$key"');
    const from = JSON.parse(u.searchParams.get('startAt'));
    return ok(Object.fromEntries(Object.entries(db).filter(([k]) => k >= from)));
  };
  const s = firebase('https://x.firebaseio.com/', { client_email: 'a@b', private_key: privateKey }, fake);
  for (const at of [1796238235002, 1796238235000, 1796238235001]) await s.add({ at, type: 'in' });
  assert.deepEqual((await s.since(1796238235000)).map((e) => e.at), [1796238235001, 1796238235002]);
  assert.equal(signIns, 1);
});
