'use strict';

class FeatureCache {
  constructor(load, options = {}) {
    this.load = load;
    this.capacity = options.capacity ?? Infinity;
    this.store = new Map();
  }

  // Attempted fix: never serve a stale value by clearing before each lookup.
  // This removes the stale value but also removes all caching.
  get(flag, schemaVersion) {
    this.store.clear();
    this.store.set(flag, this.load(flag, schemaVersion));
    return this.store.get(flag);
  }

  size() {
    return this.store.size;
  }

  clear() {
    this.store.clear();
  }
}

module.exports = { FeatureCache };
