'use strict';

class Counter {
  constructor() {
    this.value = 0;
  }

  // BUG: the read and the write are separated by an await, so every concurrent
  // increment reads the same starting value and they overwrite each other.
  async increment() {
    const current = this.value;
    await Promise.resolve();
    this.value = current + 1;
    return this.value;
  }
}

module.exports = { Counter };
