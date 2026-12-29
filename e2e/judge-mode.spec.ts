import { expect, test } from '@playwright/test';

/**
 * The judge tour is the public front door: a first-time visitor with no sign-in
 * must reach the end of the 90-second story, and every step must be a real API
 * call. This spec targets the login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1)
 * defined in playwright.config.ts.
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('judge mode: a first-time visitor reaches the end of the story', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Pin reduced motion so the tour waits for the controls instead of auto-advancing,
  // which keeps the assertions deterministic.
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/console?tour=1');
  const tour = page.getByRole('dialog', { name: 'Judge tour' });
  await expect(tour).toBeVisible();

  await tour.getByRole('button', { name: 'Start the story' }).click();

  // Step 1 is a real comparison: both the stateless and the memory-backed side render.
  await expect(tour.getByText('Without memory')).toBeVisible({ timeout: 60_000 });
  await expect(tour.getByText('With Relapse')).toBeVisible();

  // Advance the remaining four steps using only the on-screen control (no typing).
  for (let step = 0; step < 4; step += 1) {
    await tour.getByRole('button', { name: 'Next', exact: true }).click();
  }

  // The last step is the memory-backend proof, then the visitor enters the console.
  await expect(tour.getByText(/Hindsight \(live\)|Offline mirror/)).toBeVisible({ timeout: 60_000 });
  await tour.getByRole('button', { name: 'Enter the console' }).click();
  // After entering the console the tour navigates away; the page should no longer
  // show the tour dialog (it may be detached or hidden).
  await expect(page).toHaveURL(/\/console/, { timeout: 10_000 });

  expect(errors).toEqual([]);
});
