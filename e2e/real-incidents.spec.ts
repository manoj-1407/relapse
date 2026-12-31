import { expect, test } from '@playwright/test';

/**
 * The "Real incidents" console tab replays the saved checkout-api and
 * payments-gateway experiment reports. It is recorded evidence only: the tab
 * must render both walkthroughs, advance steps, and make no live experiment
 * calls. Reports are read from docs/experiments by the server.
 */
test('real incidents: recorded checkout and payment walkthroughs render and step', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.getByRole('button', { name: 'Open console', exact: true }).click();
  await page.getByLabel('Email').fill('operator@example.test');
  await page.getByLabel('Password').fill('test-operator-password');
  await page.getByRole('button', { name: 'Enter workspace' }).click();
  await expect(page.getByRole('button', { name: 'Incident lab', exact: true })).toBeVisible();

  await page.getByRole('tab', { name: /Real incidents/ }).click();

  // Checkout walkthrough (prefers the live report when both exist).
  await expect(page.getByRole('heading', { name: 'E-commerce Checkout Incident' })).toBeVisible();
  await expect(page.getByText('RECORDED EXPERIMENT', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A service experiences an incident' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Evidence is submitted to Relapse' })).toBeVisible();
  await expect(page.getByText(/mapping: checkout-api \/ db-pool-exhaustion \/ v2/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stateless assistant vs Relapse' })).toBeVisible();

  // Payment walkthrough.
  await page.getByRole('button', { name: /Payment processing incident/ }).click();
  await expect(page.getByRole('heading', { name: 'Payment Processing Incident' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A payment incident: duplicate charges after a timeout' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Evidence is submitted to Relapse' })).toBeVisible();
  await expect(page.getByText(/mapping: payments-gateway \/ duplicate-charge \/ v2/)).toBeVisible();

  expect(errors).toEqual([]);
});
