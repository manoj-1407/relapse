'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { paginate } = require('../src/paginate');

const items = [1, 2, 3, 4, 5, 6, 7];

test('a full page returns exactly pageSize items', () => {
  assert.deepEqual(paginate(items, 1, 3), [1, 2, 3]);
});

test('the final page returns the remainder', () => {
  assert.deepEqual(paginate(items, 3, 3), [7]);
});

test('out-of-range pages return an empty array', () => {
  assert.deepEqual(paginate(items, 5, 3), []);
});
