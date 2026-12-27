import { expect, test } from '@playwright/test';

/**
 * The replay page is the business-case surface: a first-time visitor sees the
 * counterfactual computed from the bundled sample dataset, with the assumptions
 * shown and the "this is a counterfactual" caveat in view. This spec targets the
 * login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1) because that is how a
 * judge first meets the page.
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('replay: a first-time visitor sees the sample counterfactual', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/replay');

  await expect(page.getByRole('heading', { name: /What would Agent Guard have/ })).toBeVisible({ timeout: 60_000 });

  // The bundled sample is labelled as the sample — never passed off as the visitor's data.
  await expect(page.getByText('Bundled sample dataset', { exact: true })).toBeVisible({ timeout: 60_000 });

  // The headline counterfactual, and the honest cost of enforcing.
  await expect(page.getByText('Failures the guard would have stopped')).toBeVisible();
  await expect(page.getByText('Working fixes it would also have stopped', { exact: true })).toBeVisible();
  await expect(page.getByText('This is a counterfactual, and the assumptions are yours')).toBeVisible();

  // The by-service table renders from the real report.
  const table = page.locator('table').first();
  await expect(table.getByRole('columnheader', { name: 'Prevented' })).toBeVisible();
  await expect(table.getByText('checkout-api')).toBeVisible();

  // Assumptions are editable, and a re-run is always offered.
  await expect(page.getByRole('button', { name: 'Re-run with these assumptions' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Upload CSV / JSON' })).toBeVisible();

  expect(errors).toEqual([]);
});
