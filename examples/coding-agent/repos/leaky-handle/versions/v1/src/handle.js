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

// Run `task` with a handle borrowed from `pool`.
// BUG: the handle is only returned on the success path, so a task that throws
// leaks its slot forever and the pool eventually reports "no free handles".
function withHandle(pool, task) {
  const handle = pool.open();
  const result = task(handle);
  pool.close();
  return result;
}

module.exports = { HandlePool, withHandle };
