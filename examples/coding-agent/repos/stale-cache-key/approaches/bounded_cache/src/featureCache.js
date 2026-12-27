'use strict';

class FeatureCache {
  constructor(load, options = {}) {
    this.load = load;
    // Keyed by flag+version and bounded: oldest entry is evicted at capacity.
    this.capacity = options.capacity ?? 1;
    this.store = new Map();
  }

  get(flag, schemaVersion) {
    const key = `${flag}@${schemaVersion}`;
    if (!this.store.has(key)) {
      this.store.set(key, this.load(flag, schemaVersion));
      if (this.store.size > this.capacity) {
        const oldest = this.store.keys().next().value;
        this.store.delete(oldest);
      }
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
