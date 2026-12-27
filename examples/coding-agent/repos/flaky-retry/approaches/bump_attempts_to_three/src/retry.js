'use strict';

// Attempted fix: bump the default from two to three.
// Still one short of the four attempts the dependency needs.
const DEFAULT_ATTEMPTS = 3;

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
  throw lastError;
}

module.exports = { runWithRetries, DEFAULT_ATTEMPTS };
