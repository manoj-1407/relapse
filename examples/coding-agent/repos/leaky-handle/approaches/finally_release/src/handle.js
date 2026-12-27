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

// Correct fix: always return the handle via finally, on both paths.
function withHandle(pool, task) {
  const handle = pool.open();
  try {
    return task(handle);
  } finally {
    pool.close();
  }
}

module.exports = { HandlePool, withHandle };
