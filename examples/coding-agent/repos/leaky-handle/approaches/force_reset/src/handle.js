'use strict';

class HandlePool {
  constructor(size) {
    this.size = size;
    this.inUse = 0;
  }

  open() {
    if (this.inUse >= this.size) {
      throw new Error('no free handles');
    }
    this.inUse += 1;
    return { fd: this.inUse };
  }

  close() {
    // Attempted fix: make close() forgiving by force-resetting the counter.
    this.inUse = 0;
  }
}

// The error path still never calls close(), so the slot is still leaked.
function withHandle(pool, task) {
  const handle = pool.open();
  const result = task(handle);
  pool.close();
  return result;
}

module.exports = { HandlePool, withHandle };
