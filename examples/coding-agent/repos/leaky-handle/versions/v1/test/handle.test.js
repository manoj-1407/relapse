'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { HandlePool, withHandle } = require('../src/handle');

test('a thrown task still returns its handle', () => {
  const pool = new HandlePool(1);
  assert.throws(() => withHandle(pool, () => { throw new Error('task failed'); }), /task failed/);
  assert.equal(pool.inUse, 0);
});

test('a single-slot pool survives a failed task', () => {
  const pool = new HandlePool(1);
  try {
    withHandle(pool, () => { throw new Error('task failed'); });
  } catch {
    // expected: the task error propagates
  }
  const handle = pool.open();
  assert.equal(handle.fd, 1);
});

test('many successful tasks do not leak handles', () => {
  const pool = new HandlePool(3);
  for (let i = 0; i < 10; i += 1) {
    withHandle(pool, () => 1);
  }
  assert.equal(pool.inUse, 0);
});
