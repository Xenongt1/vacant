import test from 'node:test';
import assert from 'node:assert/strict';
import { roomStatus, MIN } from '../status.js';

const now = Date.UTC(2026, 11, 2, 13, 30); // a Wednesday
const cls = [{ day: 'Wed', start: '13:00', end: '14:30', title: 'X' }];
const ev = (type, ago, o = {}) => ({ type, device: 'a', at: now - ago * MIN, ...o });
const state = (c, e) => roomStatus(c, e, now).state;

test('no evidence is never called free', () => assert.equal(state([], []), 'unchecked'));
test('class in session is busy', () => assert.equal(state(cls, []), 'busy'));
test('class on another day is ignored', () => assert.equal(state([{ ...cls[0], day: 'Thu' }], []), 'unchecked'));
test('seen empty during class means cancelled', () => assert.equal(state(cls, [ev('empty', 5)]), 'free'));
test('seen empty before class started does not', () => assert.equal(state(cls, [ev('empty', 35)]), 'busy'));
test('seen empty expires', () => assert.equal(state([], [ev('empty', 21)]), 'unchecked'));
test('seen full expires', () => {
  assert.equal(state([], [ev('full', 44)]), 'busy');
  assert.equal(state([], [ev('full', 46)]), 'unchecked');
});
test('check-in blocks, sharing does not', () => {
  assert.equal(state([], [ev('in', 5, { until: now + MIN })]), 'busy');
  assert.equal(state([], [ev('in', 5, { until: now + MIN, share: 1 })]), 'shared');
});
test('expired check-in is unchecked, not free', () => assert.equal(state([], [ev('in', 70, { until: now - MIN })]), 'unchecked'));
test('checkout frees the room', () => assert.equal(state([], [ev('in', 30, { until: now + MIN }), ev('out', 1)]), 'free'));
test('checkout leaves other groups in place', () =>
  assert.equal(state([], [ev('in', 30, { until: now + MIN }), ev('in', 20, { device: 'b', until: now + MIN }), ev('out', 1)]), 'busy'));
test('checkout by a stranger does nothing', () =>
  assert.equal(state([], [ev('in', 30, { until: now + MIN }), ev('out', 1, { device: 'z' })]), 'busy'));
test('door report overrides a forgotten check-in', () =>
  assert.equal(state([], [ev('in', 30, { until: now + 60 * MIN }), ev('empty', 2)]), 'free'));
test('heading counts devices once and expires', () =>
  assert.equal(roomStatus([], [ev('heading', 3), ev('heading', 1), ev('heading', 9, { device: 'b' })], now).heading, 1));
test('dated exam blocks only its own date', () => {
  const x = { day: '2026-12-02', start: '13:00', end: '16:00', title: 'Exam', approx: 'yes' };
  assert.equal(state([x], []), 'busy');
  assert.equal(state([{ ...x, day: '2026-12-09' }], []), 'unchecked');
});
test('signed-in reports are a hint and never change the window', () => {
  for (const t of ['crowd-empty', 'crowd-some', 'crowd-full']) assert.equal(state([], [ev(t, 2)]), 'unchecked');
  assert.equal(state([], [ev('in', 5, { until: now + MIN }), ev('crowd-empty', 1)]), 'busy');
});
test('crowd hint counts the latest report per account and expires', () => {
  const crowd = (e) => roomStatus([], e, now).crowd;
  assert.deepEqual(crowd([ev('crowd-empty', 9), ev('crowd-full', 2), ev('crowd-full', 1, { device: 'b' })]), { level: 'full', count: 2, at: now - MIN });
  assert.equal(crowd([ev('crowd-full', 21)]), null);
});
