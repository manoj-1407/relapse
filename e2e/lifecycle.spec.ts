import { expect, test } from '@playwright/test';

/**
 * The memory explorer is where an operator sees that memory decays: which
 * beliefs are still fresh, which need re-verifying, who recorded each one, and
 * any action that both worked and failed on the same version. This spec targets
 * the login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1) so a judge meets it
 * without an account.
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('memory lifecycle: an operator sees provenance and contradictions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Seed a contradiction through the real API: the same action both worked and
  // failed on one service version. The visitor sandbox cookie is shared with the
  // page, so the console reads exactly what we wrote.
  const context = { version: 'v2', signature: 'db-pool-exhaustion' };
  const seed = (outcome: 'worked' | 'failed') =>
    page.request.post('/api/outcome', { data: { domain: 'sre', subject: 'checkout-api', context, action: 'raise_pool_size', outcome } });
  expect((await seed('worked')).ok()).toBe(true);
  expect((await seed('failed')).ok()).toBe(true);

  await page.goto('/console/memory');

  await expect(page.getByRole('heading', { name: 'Memory lifecycle' })).toBeVisible({ timeout: 60_000 });

  // Contradictions are surfaced, not hidden.
  await expect(page.getByRole('heading', { name: 'Contradictions' })).toBeVisible();
  await expect(page.getByText('raise_pool_size').first()).toBeVisible();
  await expect(page.getByText('1 worked')).toBeVisible();
  await expect(page.getByText('1 failed')).toBeVisible();

  // Provenance is shown on every retained row.
  await expect(page.getByText('Provenance')).toBeVisible();
  await expect(page.getByText(/sre-agent/).first()).toBeVisible();

  expect(errors).toEqual([]);
});
