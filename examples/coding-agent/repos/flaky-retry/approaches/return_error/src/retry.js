'use strict';

const DEFAULT_ATTEMPTS = 2;

async function runWithRetries(task, options = {}) {
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await task(i);
    } catch (err) {
      lastError = err;
    }
  }
  // Attempted fix: hand the caller the error value instead of throwing it.
  return lastError;
}

module.exports = { runWithRetries, DEFAULT_ATTEMPTS };
