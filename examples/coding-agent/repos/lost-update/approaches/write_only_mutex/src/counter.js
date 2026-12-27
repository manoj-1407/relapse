'use strict';

class Counter {
  constructor() {
    this.value = 0;
    this._tail = Promise.resolve();
  }

  // Attempted fix: put a queue around the write. The read still happens before
  // the queue is entered, so concurrent calls read the same stale value.
  async increment() {
    const current = this.value;
    await new Promise((resolve) => {
      this._tail = this._tail.then(() => {
        this.value = current + 1;
        resolve();
      });
    });
    return this.value;
  }
}

module.exports = { Counter };
