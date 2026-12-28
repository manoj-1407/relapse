import { expect, test } from '@playwright/test';

/**
 * The Agent Guard workbench. An operator composes one guarded action, reads the
 * real verdict, then records what actually happened — and watches memory change
 * the next verdict on the same screen. Runs against the login-free server
 * (port 8788, RELAPSE_PUBLIC_DEMO=1).
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('agent guard: records an outcome and the next verdict flips from allow to block', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // A subject, signature and action memory has never seen, so nothing is on
  // record for the first call and no cross-service transfer can interfere.
  const tag = Date.now();
  const subject = `e2e-guard-${tag}`;
  const signature = `e2e-sig-${tag}`;
  const action = `e2e_probe_${tag}`;

  await page.goto('/console/guard');
  await expect(page.getByRole('heading', { name: 'Agent Guard' })).toBeVisible({ timeout: 60_000 });

  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('Failure signature').fill(signature);
  await page.getByLabel('Version').fill('v9');
  await page.getByLabel('Proposed action').fill(action);
  await page.getByRole('button', { name: /Ask Agent Guard/ }).click();

  // Nothing is on record, so the guard clears it.
  await expect(page.getByText('ALLOW', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Evidence behind the verdict' })).toBeVisible();

  // Report the real outcome: it did not work. The guard re-evaluates and now blocks.
  await page.getByRole('button', { name: /It failed/ }).click();
  await expect(page.getByText('BLOCK', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/verified to fail/)).toBeVisible();
  await expect(page.getByText(/Recorded .* as failed/)).toBeVisible();

  expect(errors).toEqual([]);
});

test('the public Agent Guard page guards an action with no login', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const tag = Date.now();
  const subject = `e2e-public-guard-${tag}`;
  const signature = `e2e-public-sig-${tag}`;
  const action = `e2e_public_probe_${tag}`;

  await page.goto('/guard');
  await expect(page.getByRole('heading', { name: /Ask the guard/ })).toBeVisible({ timeout: 60_000 });

  await page.getByLabel('Subject').fill(subject);
  await page.getByLabel('Failure signature').fill(signature);
  await page.getByLabel('Version').fill('v9');
  await page.getByLabel('Proposed action').fill(action);
  await page.getByRole('button', { name: /Ask Agent Guard/ }).click();

  await expect(page.getByText('ALLOW', { exact: true }).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /It failed/ }).click();
  await expect(page.getByText('BLOCK', { exact: true }).first()).toBeVisible({ timeout: 30_000 });

  expect(errors).toEqual([]);
});
