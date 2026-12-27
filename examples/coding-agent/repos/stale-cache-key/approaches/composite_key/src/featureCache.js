'use strict';

class FeatureCache {
  constructor(load, options = {}) {
    this.load = load;
    // Attempted fix: key by flag+version, but with an unbounded Map.
    this.capacity = options.capacity ?? Infinity;
    this.store = new Map();
  }

  get(flag, schemaVersion) {
    const key = `${flag}@${schemaVersion}`;
    if (!this.store.has(key)) {
      this.store.set(key, this.load(flag, schemaVersion));
    }
    return this.store.get(key);
  }

  size() {
    return this.store.size;
  }

  clear() {
    this.store.clear();
  }
}

module.exports = { FeatureCache };
