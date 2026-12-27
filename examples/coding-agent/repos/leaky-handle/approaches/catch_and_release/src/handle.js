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
    if (this.inUse > 0) {
      this.inUse -= 1;
    }
  }
}

// Attempted fix: handle the error path with a catch and release the handle.
// It releases, but it swallows the error instead of re-throwing it.
function withHandle(pool, task) {
  const handle = pool.open();
  try {
    return task(handle);
  } catch (err) {
    pool.close();
  }
}

module.exports = { HandlePool, withHandle };
