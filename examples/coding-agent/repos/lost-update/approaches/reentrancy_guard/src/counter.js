'use strict';

class Counter {
  constructor() {
    this.value = 0;
    this._busy = false;
  }

  // Attempted fix: refuse to start a second increment while one is running.
  // The later calls are silently dropped instead of queued.
  async increment() {
    if (this._busy) {
      return this.value;
    }
    this._busy = true;
    const current = this.value;
    await Promise.resolve();
    this.value = current + 1;
    this._busy = false;
    return this.value;
  }
}

module.exports = { Counter };
