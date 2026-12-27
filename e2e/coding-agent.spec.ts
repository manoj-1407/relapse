import { expect, test } from '@playwright/test';

/**
 * The coding-agent page is the second headline bet: a real agent loop shown
 * side by side with and without memory. On a deployment with no model key it
 * replays the last recorded run (clearly labelled "recorded") and offers a live
 * re-run. This spec targets the login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1).
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('coding agent: a first-time visitor sees the recorded run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/console/coding');

  await expect(page.getByRole('heading', { name: 'A coding agent, told twice.' })).toBeVisible({ timeout: 60_000 });

  // The last recorded run is labelled as recorded, never passed off as live.
  await expect(page.getByText(/^Recorded run/)).toBeVisible({ timeout: 60_000 });

  // The comparison is the point: both arms, and the memory-only columns.
  const table = page.locator('table').first();
  await expect(table.getByText('Stateless (no memory)')).toBeVisible();
  await expect(table.getByText('Guarded (Relapse)')).toBeVisible();
  await expect(table.getByRole('columnheader', { name: 'Blocked by memory' })).toBeVisible();

  // A live re-run is always offered.
  await expect(page.getByRole('button', { name: 'Run it live now' })).toBeEnabled();

  expect(errors).toEqual([]);
});
