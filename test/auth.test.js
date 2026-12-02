import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { googleAccount, makeSession, readSession } from '../auth.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const certs = async () => ({ ok: true, json: async () => ({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] }) });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (claims, alg = 'RS256') => {
  const t = `${b64({ alg, kid: 'k' })}.${b64({ aud: 'me', iss: 'https://accounts.google.com', exp: Date.now() / 1000 + 60, sub: '42', ...claims })}`;
  return `${t}.${sign('RSA-SHA256', Buffer.from(t), privateKey).toString('base64url')}`;
};
test('accepts a valid Google token and rejects bad ones', async () => {
  assert.equal(await googleAccount(token({}), 'me', certs), '42');
  for (const bad of [token({ aud: 'other' }), token({ iss: 'evil' }), token({ exp: 1 }), token({}, 'none'), `${token({}).slice(0, -8)}AAAAAAAA`, 'junk']) {
    await assert.rejects(googleAccount(bad, 'me', certs));
  }
});
test('sessions cannot be forged or outlive 30 days', () => {
  const s = makeSession('secret', '42');
  assert.ok(readSession('secret', s));
  assert.ok(!readSession('secret', s).includes('42.'));
  assert.equal(readSession('other', s), null);
  assert.equal(readSession('secret', s.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))), null);
  assert.equal(readSession('secret', s, Date.now() + 31 * 86_400_000), null);
  assert.equal(readSession('secret', undefined), null);
});
