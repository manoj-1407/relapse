'use strict';

// The documented default retry budget.
// BUG: two attempts is too few for the flaky dependency this helper guards,
// which needs four attempts before it starts succeeding.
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
  throw lastError;
}

module.exports = { runWithRetries, DEFAULT_ATTEMPTS };
