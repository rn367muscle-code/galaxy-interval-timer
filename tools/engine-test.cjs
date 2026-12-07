'use strict';
const assert = require('node:assert/strict');
const { Engine, build, sanitize } = require('../js/timer.js');
let checks = 0;
function test(name, fn) { fn(); checks++; console.log('PASS ' + name); }
const small = { prepare: 1, work: 2, rest: 1, cycles: 2, sets: 2, between: 1, cool: 1 };
test('HIIT: exact order, sets and no trailing rest; total 13 seconds', () => {
  const s = build('hiit', small);
  assert.deepEqual(s.map(p => p.name), ['準備', '鍛鍊', '休息', '鍛鍊', '循環之間的休息', '鍛鍊', '休息', '鍛鍊', '冷卻']);
  assert.equal(s.find(p => p.name === '循環之間的休息').kind, 'between');
  assert.equal(s.reduce((a, p) => a + p.duration, 0), 13);
  assert.equal(build('hiit', { ...small, between: 0 }).filter(p => p.name === '循環之間的休息').length, 0);
});
test('Cycle: each segment including final rest/custom repeats', () => {
  const s = build('cycle', { ...small, custom: [{ name: '伸展', duration: 3, kind: 'custom' }] });
  assert.deepEqual(s.map(p => p.name), ['準備', '鍛鍊', '休息', '伸展', '鍛鍊', '休息', '伸展', '冷卻']);
  assert.equal(s.reduce((a, p) => a + p.duration, 0), 14);
});
test('Defensive values and zero-length phases', () => {
  assert.equal(sanitize('hiit', { cycles: NaN, work: -7, cool: 99999, custom: [null] }).cycles, 4);
  assert.equal(sanitize('hiit', { cool: 99999 }).cool, 5999);
  assert.equal(sanitize('hiit', { cycles: 0 }).cycles, 1);
  assert.equal(sanitize('toString', {}).cycles, 4);
  assert.equal(build('hiit', { prepare: 0, work: 0, rest: 0, cool: 0 }).length, 0);
});
test('Timestamp fast-forward, one catch-up event and no pulse burst', () => {
  let now = 0; const events = [], e = new Engine('hiit', small, v => events.push(v), () => now);
  e.start(); events.length = 0; now = 9000; const s = e.tick(true);
  assert.equal(s.phase, '休息'); assert.equal(s.remaining, 1); assert.equal(s.totalRemaining, 4);
  assert.deepEqual(events.map(v => v.type), ['phase']); assert.equal(s.cyclesDone, 2);
  e.tick(); assert.deepEqual(events.map(v => v.type), ['phase'], 'No immediate pulse after a catch-up sound');
  now = 13000; assert.equal(e.tick().finished, true); assert.equal(events.at(-1).type, 'end');
  e.tick(); assert.equal(events.filter(v => v.type === 'end').length, 1);
});
test('Pause freezes active time, speed change is continuous, skip and reset', () => {
  let now = 0; const e = new Engine('hiit', small, () => {}, () => now);
  e.start(); now = 500; e.pause(); const paused = e.snapshot(); now = 12000;
  assert.equal(e.snapshot().remaining, paused.remaining); e.start(); now += 250; assert.equal(e.snapshot().remaining, .25);
  e.setSpeed(2); now += 125; assert.equal(e.tick().phase, '鍛鍊');
  e.skip(); assert.equal(e.snapshot().phase, '休息'); e.reset(); assert.equal(e.snapshot().remaining, 1); assert.equal(e.snapshot().running, false);
});
test('Stopwatch preparation, >=3 infinite loops, loop events, pause', () => {
  let now = 0; const events = [], e = new Engine('stopwatch', { prepare: 1, loop: 2 }, v => events.push(v.type), () => now);
  assert.deepEqual(build('stopwatch', { prepare: 1, loop: 2 }).map(p => p.name), ['準備']);
  e.start(); now = 1000; assert.equal(e.tick().phase, '時間回圈');
  for (const instant of [3000, 5000, 7000]) { now = instant; e.tick(); }
  assert.equal(e.snapshot().loops, 3);
  assert.equal(events.filter(v => v === 'loop').length, 3); assert.equal(e.snapshot().totalRemaining, null);
  e.pause(); const before = e.snapshot().elapsed; now += 20000; assert.equal(e.snapshot().elapsed, before);
});
test('Pulses once per second, finished cycles and all-zero completion', () => {
  let now = 0; const events = [], e = new Engine('cycle', { prepare: 0, work: 3, rest: 0, cycles: 1, cool: 0 }, v => events.push(v.type), () => now);
  e.start(); e.tick(); e.tick(); now = 1000; e.tick(); now = 2000; e.tick(); now = 3000; e.tick();
  assert.equal(events.filter(v => v === 'pulse').length, 3); assert.equal(e.snapshot().cyclesDone, 1); assert.equal(e.snapshot().totalRemaining, 0);
  const empty = new Engine('hiit', { prepare: 0, work: 0, rest: 0, cool: 0 }); assert.equal(empty.snapshot().finished, true);
});
console.log(`${checks} engine checks passed`);
