import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { email: 'operator@example.test', password: 'test-operator-password' } });
  await page.request.post('/api/reset');
  await page.goto('/');
});

test('landing navigation, console entry, and theme toggle work', async ({ page }) => {
  await expect(page.getByRole('heading', { name: /Stop making the same fix twice/ })).toBeVisible();
  await page.getByRole('button', { name: 'Open operator console' }).first().click();
  await expect(page.getByRole('heading', { name: 'Run the incident loop yourself' })).toBeVisible();

  const currentTheme = await page.locator('html').getAttribute('data-theme');
  const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
  await page.getByRole('button', { name: `Switch to ${nextTheme} mode` }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
  await page.getByRole('button', { name: `Switch to ${currentTheme} mode` }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', currentTheme);

  await page.getByRole('button', { name: 'Relapse home', exact: true }).click();
  await expect(page.getByRole('heading', { name: /The on-call agent that remembers/ })).toBeVisible();
  await page.getByRole('button', { name: /Explore the decision loop/ }).click();
  await expect(page.locator('#demo')).toBeInViewport();
});

test('simulator runs incidents, restores the session, and resets cleanly', async ({ page }) => {
  await page.getByRole('button', { name: 'Open the live console' }).first().click();
  await page.getByRole('button', { name: 'Fire', exact: true }).click();
  await expect(page.getByText('Chosen action', { exact: true })).toHaveCount(2);

  await page.getByRole('button', { name: '×3' }).click();
  await expect(page.getByRole('row')).toHaveCount(5);
  await page.reload();
  await page.getByRole('button', { name: 'Console', exact: true }).click();
  await expect(page.getByRole('row')).toHaveCount(5);

  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.getByRole('heading', { name: 'Recent incidents' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Reset session' })).toBeEnabled();
});

test('scenario, graph, reflection, postmortem, and bank controls work', async ({ page }) => {
  await page.getByRole('button', { name: 'Open the live console' }).first().click();

  let scenarioCalls = 0;
  await page.route('**/api/scenario', async (route) => {
    scenarioCalls += 1;
    await route.continue();
  });
  await page.getByRole('tab', { name: /Scenarios/ }).click();
  await expect(page.getByRole('heading', { name: 'Scenario ready' })).toBeVisible();
  expect(scenarioCalls).toBe(0);
  await page.getByRole('button', { name: /A week of on-call/ }).click();
  await page.getByRole('button', { name: 'Run selected scenario' }).click();
  await expect(page.getByRole('heading', { name: 'A week of on-call' })).toBeVisible({ timeout: 60_000 });
  expect(scenarioCalls).toBe(1);

  await page.request.post('/api/incident', {
    data: { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
  });
  await page.getByRole('tab', { name: /Memory graph/ }).click();
  const graph = page.locator('svg[viewBox="0 0 900 540"]');
  await expect(graph).toBeVisible();
  await graph.locator('g g[transform^="translate"]').first().hover();
  await expect(page.getByText(/outcomes?/).last()).toBeVisible();

  await page.getByRole('tab', { name: /Journal/ }).click();
  await page.getByRole('button', { name: 'Reflect', exact: true }).click();
  await expect(page.getByText(/remembered outcomes/)).toBeVisible();

  await page.getByPlaceholder(/Raising the pool size above 40/).fill('Keep database pool capacity aligned with replica count.');
  await page.getByRole('button', { name: 'Retain note' }).click();
  await expect(page.getByText('Retained. The agent will recall this next time.')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh memory bank' }).click();
  await expect(page.getByText(/Bank .*retained outcomes/)).toBeVisible();
});


test('consecutive incident actions keep the console responsive and refresh memory views', async ({ page }) => {
  await page.getByRole('button', { name: 'Open the live console' }).first().click();

  const fire = page.getByRole('button', { name: 'Fire', exact: true });
  await fire.click();
  await expect(fire).toBeEnabled({ timeout: 60_000 });
  await fire.click();
  await expect(fire).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByRole('row')).toHaveCount(3);

  await page.getByRole('tab', { name: /Memory graph/ }).click();
  await expect(page.locator('svg[viewBox="0 0 900 540"]')).toBeVisible();

  await page.getByRole('tab', { name: /Journal/ }).click();
  await page.getByRole('button', { name: 'Refresh memory bank' }).click();
  await expect(page.getByText(/Bank .*retained outcomes/)).toBeVisible();
});
