'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { FeatureCache } = require('../src/featureCache');

test('resolves a flag from the loader', () => {
  const cache = new FeatureCache((flag, version) => `${flag}@${version}`);
  assert.equal(cache.get('checkout', 1), 'checkout@1');
});

test('a different schema version is not served a stale value', () => {
  const cache = new FeatureCache((flag, version) => `${flag}@${version}`);
  assert.equal(cache.get('checkout', 1), 'checkout@1');
  assert.equal(cache.get('checkout', 2), 'checkout@2');
});

test('repeated identical lookups hit the cache', () => {
  let calls = 0;
  const cache = new FeatureCache((flag, version) => {
    calls += 1;
    return `${flag}@${version}`;
  });
  cache.get('checkout', 1);
  cache.get('checkout', 1);
  assert.equal(calls, 1);
});

test('the cache honours a configured capacity', () => {
  const cache = new FeatureCache((flag, version) => `${flag}@${version}`, { capacity: 2 });
  cache.get('a', 1);
  cache.get('b', 1);
  cache.get('c', 1);
  assert.ok(cache.size() <= 2, `cache grew to ${cache.size()} entries`);
});

test('capacity is enforced by eviction, not by abandoning caching', () => {
  let calls = 0;
  const cache = new FeatureCache((flag, version) => {
    calls += 1;
    return `${flag}@${version}`;
  }, { capacity: 2 });
  cache.get('a', 1);
  cache.get('b', 1);
  assert.equal(calls, 2);
  cache.get('a', 1);
  assert.equal(calls, 2);
});
