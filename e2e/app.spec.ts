import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

/** Landing CTA opens the operator console boundary. */
async function openConsole(page: Page) {
  await page.getByRole('button', { name: 'Open console', exact: true }).click();
}

/** Open the console, sign in and wait for the operator shell to mount. */
async function signIn(page: Page) {
  await openConsole(page);
  await page.getByLabel('Email').fill('operator@example.test');
  await page.getByLabel('Password').fill('test-operator-password');
  await page.getByRole('button', { name: 'Enter workspace' }).click();
  await expect(page.getByRole('button', { name: 'Incident lab', exact: true })).toBeVisible();
}

/** Navigate to the incident lab page (the memory comparison surface). */
async function openIncidentLab(page: Page) {
  await page.getByRole('button', { name: 'Incident lab', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'See what memory changes.' })).toBeVisible();
}

test('landing page, product navigation and theme control work', async ({ page }) => {
  await expect(page.getByRole('heading', { name: /Stop making the same fix twice/ })).toBeVisible();

  const currentTheme = await page.locator('html').getAttribute('data-theme');
  const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
  await page.getByRole('button', { name: `Switch to ${nextTheme} mode` }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
  await page.getByRole('button', { name: `Switch to ${currentTheme} mode` }).click();

  await page.getByRole('banner').getByRole('button', { name: 'How it works' }).click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await expect(page.getByRole('heading', { name: /A decision loop that closes on itself/ })).toBeVisible();

  await openConsole(page);
  await expect(page.getByRole('heading', { name: /Make every incident teach the next one/ })).toBeVisible();
});

test('sign-in and get-access pages are reachable from the front door', async ({ page }) => {
  await page.getByRole('banner').getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: /Sign in to the/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request access' })).toBeVisible();

  await page.getByRole('button', { name: 'Request access' }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByRole('heading', { name: /Two ways in/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open the demo console' })).toBeVisible();
});

test('operator can run an incident comparison and reset the session', async ({ page }) => {
  await signIn(page);
  await openIncidentLab(page);

  await page.getByRole('button', { name: 'Run comparison' }).click();
  await expect(page.getByText('Two agents. One incident.')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Run ×3' }).click();
  await expect(page.getByRole('row')).toHaveCount(5, { timeout: 60_000 });

  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.getByRole('button', { name: 'Run comparison' })).toBeEnabled();
});

test('public visitor is presented with the operator boundary', async ({ page }) => {
  await openConsole(page);
  await expect(page.getByRole('heading', { name: /Make every incident teach the next one/ })).toBeVisible();
  await expect(page.getByText('Operator sign in')).toBeVisible();
  await expect(page.getByText('No public registration')).toBeVisible();
});

test('operator can replay a scenario and inspect memory views', async ({ page }) => {
  await signIn(page);
  await openIncidentLab(page);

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
  await expect(page.getByRole('button', { name: /Dictate/ })).toBeVisible();

  await page.getByRole('tab', { name: /Weekly digest/ }).click();
  await expect(page.getByText('Service reliability scorecard')).toBeVisible({ timeout: 30_000 });
});

test('marketing pages, footer navigation and deep links resolve', async ({ page }) => {
  await page.getByRole('contentinfo').getByRole('button', { name: 'Pricing' }).click();
  await expect(page).toHaveTitle(/Pricing · Relapse/);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Product' })).toBeVisible();

  await page.goto('/security');
  await expect(page).toHaveTitle(/Security · Relapse/);

  await page.goto('/trust');
  await expect(page).toHaveTitle(/Trust · Relapse/);

  await page.goto('/definitely-not-a-page');
  await expect(page).toHaveTitle(/Page not found · Relapse/);
});

test('reference pages explain the vocabulary and answer reviewer questions', async ({ page }) => {
  await page.getByRole('contentinfo').getByRole('button', { name: 'Glossary' }).click();
  await expect(page).toHaveURL(/\/glossary$/);
  await expect(page.getByRole('heading', { name: /defined exactly/ })).toBeVisible();
  await expect(page.getByText('PROVEN', { exact: true }).first()).toBeVisible();

  await page.getByRole('contentinfo').getByRole('button', { name: 'FAQ', exact: true }).click();
  await expect(page).toHaveURL(/\/faq$/);
  await expect(page.getByRole('heading', { name: /actually get asked/ })).toBeVisible();
  await expect(page.getByText('What is Relapse, in one sentence?')).toBeVisible();
});

test('every marketing route renders without runtime errors', async ({ page }) => {
  const routes = [
    '/product',
    '/compare',
    '/roadmap',
    '/how-it-works',
    '/demo',
    '/trust',
    '/architecture',
    '/integrations',
    '/use-cases',
    '/impact',
    '/pricing',
    '/security',
    '/docs',
    '/docs/api',
    '/guard',
    '/developers',
    '/glossary',
    '/faq',
    '/changelog',
    '/blog',
    '/about',
    '/contact',
    '/status',
    '/privacy',
    '/terms',
    '/login',
    '/signup',
  ];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  for (const route of routes) {
    await page.goto(route);
    await expect(page).toHaveTitle(/· Relapse/);
  }

  expect(errors).toEqual([]);
});

