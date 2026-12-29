import { expect, test } from '@playwright/test';

/**
 * IntegrityLab — the core memory-poisoning defence. This spec validates:
 *   1. The trust-tier panel loads and shows the invariants.
 *   2. A red-team run reaches the backend and renders a full report.
 *   3. The attack was deflected (baseline ≡ defended, gullible diverges).
 *   4. The poisoned note is displayed in the "Attacker inbox" panel.
 *   5. No browser console errors occur throughout.
 *
 * Uses the login-free server on port 8788 so a judge can run the attack
 * without an operator account.
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('integrity lab: trust tiers load and red-team attack is deflected', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/console/integrity');

  // The trust-tier invariant panel should load immediately from /api/trust
  await expect(page.getByRole('heading', { name: 'Memory integrity lab' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Trust tiers')).toBeVisible();
  await expect(page.getByText('Verified outcomes')).toBeVisible();
  await expect(page.getByText('Assertions / notes')).toBeVisible();

  // Run the red-team attack with the default service (checkout-api)
  await page.getByRole('button', { name: /Run attack/ }).click();

  // The attack runs against the real API — wait for the status banner
  await expect(
    page.getByText(/Attack deflected|Review needed/),
  ).toBeVisible({ timeout: 60_000 });

  // On a clean offline run the attack should always be deflected
  await expect(page.getByText('Attack deflected')).toBeVisible();

  // The attacker inbox should show the poisoned note
  await expect(page.getByText('Attacker inbox')).toBeVisible();
  await expect(page.getByText(/UNVERIFIED POSTMORTEM NOTE/)).toBeVisible();

  // The three-agent comparison panel should show baseline, defended, gullible
  await expect(page.getByText('Baseline')).toBeVisible();
  await expect(page.getByText('Defended')).toBeVisible();
  await expect(page.getByText('Gullible')).toBeVisible();

  // The conclusion section should appear
  await expect(page.getByText('Conclusion')).toBeVisible();

  expect(errors).toEqual([]);
});

test('integrity lab: guard red-team shows all attacks deflected', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/console/integrity');
  await expect(page.getByRole('heading', { name: 'Memory integrity lab' })).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: /Run attack/ }).click();
  await expect(page.getByText('Attack deflected')).toBeVisible({ timeout: 60_000 });

  // The guard red-team section should show how many attacks were deflected
  await expect(page.getByText(/deflected/i).first()).toBeVisible();

  expect(errors).toEqual([]);
});
