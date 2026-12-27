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

test('entries for different flags coexist', () => {
  let calls = 0;
  const cache = new FeatureCache((flag, version) => {
    calls += 1;
    return `${flag}@${version}`;
  });
  cache.get('checkout', 1);
  cache.get('cart', 1);
  cache.get('checkout', 1);
  assert.equal(calls, 2);
});
