'use strict';

// Correct fix: raise the default retry budget to cover the flaky dependency.
const DEFAULT_ATTEMPTS = 5;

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
