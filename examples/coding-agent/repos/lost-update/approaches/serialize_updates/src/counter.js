'use strict';

class Counter {
  constructor() {
    this.value = 0;
    this._tail = Promise.resolve();
  }

  // Correct fix: chain each full read-modify-write so they run one at a time.
  increment() {
    const run = async () => {
      const current = this.value;
      await Promise.resolve();
      this.value = current + 1;
      return this.value;
    };
    this._tail = this._tail.then(run);
    return this._tail;
  }
}

module.exports = { Counter };
