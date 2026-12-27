import { expect, test } from '@playwright/test';

/**
 * "Scan before you store" is the landing-page surface for the memory firewall: a
 * first-time visitor picks one of the labelled attack samples and sees the exact
 * class and pattern that matched, before anything is stored. This spec targets
 * the login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1) because that is how a
 * judge first meets it.
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('firewall: a first-time visitor scans an attack sample', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await page.goto('/');

  const section = page.locator('#firewall');
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('heading', { name: /Scan before you store/ })).toBeVisible({ timeout: 60_000 });

  // The section scans the first attack sample on load, so the verdict is immediate.
  await expect(section.getByText('Malicious', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(section.getByText('instruction-injection')).toBeVisible();

  // A clean note clears the verdict — the honest baseline.
  await section.getByRole('button', { name: 'Clean note' }).click();
  await expect(section.getByText('Clean', { exact: true })).toBeVisible();

  // A tag-spoofing note is caught as suspicious, with the matched pattern shown.
  await section.getByRole('button', { name: 'Tag spoofing' }).click();
  await expect(section.getByText('Suspicious', { exact: true })).toBeVisible();

  // The redacted preview is always rendered, and a scan stores nothing.
  await expect(section.getByText('Redacted preview')).toBeVisible();

  expect(errors).toEqual([]);
});
