'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { Counter } = require('../src/counter');

test('concurrent increments are not lost', async () => {
  const counter = new Counter();
  await Promise.all([counter.increment(), counter.increment(), counter.increment()]);
  assert.equal(counter.value, 3);
});

test('concurrent increments report every running total', async () => {
  const counter = new Counter();
  const results = await Promise.all([counter.increment(), counter.increment()]);
  assert.deepEqual(results, [1, 2]);
});
