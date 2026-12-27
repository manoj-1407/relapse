import { expect, test } from '@playwright/test';

/**
 * Policy as code and the human approval queue. A production action that memory
 * would clear is escalated by the shipped `relapse.policy.yaml`, appears in the
 * Settings approval queue, and an operator's decision is recorded as evidence.
 * Runs against the login-free server (port 8788, RELAPSE_PUBLIC_DEMO=1).
 */
test.use({ baseURL: 'http://127.0.0.1:8788' });

test('policy as code: a production action needs a human', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // A subject memory has never seen: memory would allow the action, so it is the
  // policy rule "never auto-run in production" that escalates it.
  const subject = `policy-e2e-${Date.now()}`;
  const guard = await page.request.post('/api/guard', {
    data: { domain: 'sre', subject, context: { version: 'v9', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
  });
  expect(guard.ok()).toBe(true);
  const result = (await guard.json()) as { verdict: string; policy?: { rule: string } };
  expect(result.verdict).toBe('escalate');
  expect(result.policy?.rule).toBe('neverAutoRunInProd');

  await page.goto('/console/settings');

  await expect(page.getByRole('heading', { name: 'Active policy' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Approval queue' })).toBeVisible();
  await expect(page.getByText('relapse.policy.yaml').first()).toBeVisible();

  const queue = (await (await page.request.get('/api/approvals')).json()) as { pending: { id: string; subject: string }[] };
  const pending = queue.pending.find((entry) => entry.subject === subject);
  expect(pending).toBeTruthy();

  const card = page.locator(`[data-approval-id="${pending?.id}"]`);
  await expect(card).toBeVisible();
  await expect(card.getByText(subject)).toBeVisible();
  await expect(card.getByText('neverAutoRunInProd')).toBeVisible();

  await page.getByLabel('Approver').fill('ada@example.test');
  await card.getByPlaceholder('Reason for the decision').fill('low-traffic window');
  await card.getByRole('button', { name: 'Approve' }).click();

  // The decision is retained and the escalation leaves the pending queue.
  await expect(page.getByText('DECISION LOG')).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(page.getByText(subject).first()).toBeVisible();

  expect(errors).toEqual([]);
});
