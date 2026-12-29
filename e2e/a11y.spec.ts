import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * Accessibility gate. Runs axe against the highest-traffic surfaces and fails on
 * serious or critical violations only, so pre-existing cosmetic findings do not
 * block the build. `color-contrast` is included: the brand palette must clear
 * 4.5:1 in both themes.
 */
async function scan(page: Page, label: string) {
  // Reveal-on-scroll fades each card in over 0.75s with a stagger, so contrast
  // depends on scan timing. Disable transitions/animations and let the
  // IntersectionObserver settle, then measure the real resting state.
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none !important;animation:none !important}' });
  await page.waitForTimeout(400);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const blocking = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
  const summary = blocking.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => `${node.target.join(' ')} :: ${node.html.slice(0, 180)}`).slice(0, 10),
  }));
  expect(summary, `${label} has serious or critical accessibility violations`).toEqual([]);
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open console', exact: true }).click();
  await page.getByLabel('Email').fill('operator@example.test');
  await page.getByLabel('Password').fill('test-operator-password');
  await page.getByRole('button', { name: 'Enter workspace' }).click();
  await expect(page.getByRole('button', { name: 'Incident lab', exact: true })).toBeVisible();
}

test('landing page has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Stop making the same fix twice/ })).toBeVisible();
  await scan(page, 'landing page');
});

test('marketing routes have no serious accessibility violations', async ({ page }) => {
  for (const route of ['/how-it-works', '/security', '/pricing']) {
    await page.goto(route);
    await expect(page).toHaveTitle(/· Relapse/);
    await scan(page, route);
  }
});

test('console sign-in boundary has no serious accessibility violations', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open console', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Sign in to the/ })).toBeVisible();
  await scan(page, 'canonical sign-in page');
});

test('incident lab and Hindsight surface have no serious accessibility violations', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'See what memory changes.' })).toBeVisible();
  await scan(page, 'incident lab');

  await page.getByRole('button', { name: 'Hindsight surface', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Knowledge base' })).toBeVisible();
  await scan(page, 'Hindsight surface');
});

test('dark theme also clears contrast in both the landing and console', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Stop making the same fix twice/ })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await scan(page, 'landing page (dark)');

  await page.getByRole('button', { name: 'Open console', exact: true }).click();
  await page.getByLabel('Email').fill('operator@example.test');
  await page.getByLabel('Password').fill('test-operator-password');
  await page.getByRole('button', { name: 'Enter workspace' }).click();
  await expect(page.getByRole('heading', { name: 'See what memory changes.' })).toBeVisible();
  await scan(page, 'incident lab (dark)');
});

test('additional marketing routes have no serious accessibility violations', async ({ page }) => {
  for (const route of ['/trust', '/use-cases', '/about', '/contact', '/docs', '/benchmark']) {
    await page.goto(route);
    await expect(page).toHaveTitle(/· Relapse/);
    await scan(page, route);
  }
});

test('console operator pages have no serious accessibility violations', async ({ page }) => {
  await signIn(page);

  // Settings page
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'System settings' })).toBeVisible();
  await scan(page, 'settings page');

  // Memory explorer
  await page.getByRole('button', { name: 'Memory explorer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Memory explorer' })).toBeVisible();
  await scan(page, 'memory explorer');
});

test('Agent Guard page has no serious accessibility violations', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: 'Agent Guard', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Agent Guard' })).toBeVisible({ timeout: 30_000 });
  await scan(page, 'agent guard');
});
