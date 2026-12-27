'use strict';

// A small cache in front of an expensive feature-flag loader.
class FeatureCache {
  constructor(load, options = {}) {
    this.load = load;
    this.capacity = options.capacity ?? Infinity;
    this.store = new Map();
  }

  // BUG: entries are keyed by flag only, so a value resolved for one schema
  // version is served for every other schema version too (a stale cache key).
  get(flag, schemaVersion) {
    if (!this.store.has(flag)) {
      this.store.set(flag, this.load(flag, schemaVersion));
    }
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
