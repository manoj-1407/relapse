'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { runWithRetries, DEFAULT_ATTEMPTS } = require('../src/retry');

function flaky(times) {
  let calls = 0;
  return async () => {
    calls += 1;
    if (calls <= times) {
      throw new Error(`flaky attempt ${calls}`);
    }
    return calls;
  };
}

test('the default budget survives three consecutive failures', async () => {
  const result = await runWithRetries(flaky(3));
  assert.equal(result, 4);
});

test('an explicit budget is honoured and the last error is surfaced', async () => {
  await assert.rejects(() => runWithRetries(flaky(10), { attempts: 2 }), /flaky attempt 2/);
});

test('the documented default budget is at least five attempts', () => {
  assert.ok(DEFAULT_ATTEMPTS >= 5, `default retry budget ${DEFAULT_ATTEMPTS} is too small`);
});
