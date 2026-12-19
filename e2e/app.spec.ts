import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

async function signIn(page: Page) {
  await page.getByRole('button', { name: 'Open operator console' }).click();
  await page.getByLabel('Email').fill('operator@example.test');
  await page.getByLabel('Password').fill('test-operator-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'See what memory changes.' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset session' }).click();
}

test('landing page, product navigation and theme control work', async ({ page }) => {
  await expect(page.getByRole('heading', { name: /Stop making the same fix twice/ })).toBeVisible();
  await signIn(page);
  await page.getByRole('button', { name: 'Relapse home' }).click();

  const currentTheme = await page.locator('html').getAttribute('data-theme');
  const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
  await page.getByRole('button', { name: `Switch to ${nextTheme} mode` }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
  await page.getByRole('button', { name: `Switch to ${currentTheme} mode` }).click();

  await page.getByRole('button', { name: 'Applications' }).click();
  await expect(page.locator('#applications')).toBeInViewport();
});

test('operator can run an incident comparison and reset the session', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.getByText('Two agents. One incident.')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Run ×3' }).click();
  await expect(page.getByRole('row')).toHaveCount(5, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.getByRole('button', { name: 'Run comparison' })).toBeEnabled();
});

test('public visitor is restricted to the isolated scenario lab', async ({ page }) => {
  await page.getByRole('button', { name: 'Open operator console' }).click();
  await expect(page.getByRole('heading', { name: /Incident memory, with an operator boundary/ })).toBeVisible();
  await expect(page.getByText('Operator sign in')).toBeVisible();
  await expect(page.getByText('There is no public self-registration.')).toBeVisible();
});

test('operator can replay a scenario and inspect memory views', async ({ page }) => {
  await signIn(page);
  await page.getByRole('tab', { name: /Scenarios/ }).click();
  await page.getByRole('button', { name: 'Run scenario' }).click();
  await expect(page.getByRole('heading', { name: /The v2 migration/ })).toBeVisible({ timeout: 60_000 });

  await page.getByRole('tab', { name: /Live test/ }).click();
  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.getByText('Two agents. One incident.')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('tab', { name: /Memory graph/ }).click();
  await expect(page.locator('svg[viewBox="0 0 900 540"]')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('tab', { name: /Learning journal/ }).click();
  await expect(page.getByText('Ask the agent what it has learned')).toBeVisible();
});
