import test from 'node:test';
import assert from 'node:assert/strict';
import { matchRooms } from '../gemini.js';
test('invented and busy rooms are dropped', async () => {
  const fake = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"understood":"a lab","ids":["made-up","b","a","a"]}' }] } }] }) });
  const r = await matchRooms('a lab', { now: 0, rooms: [{ id: 'a', state: 'free' }, { id: 'b', state: 'busy' }] }, fake);
  assert.deepEqual(r.ids, ['a']);
});
