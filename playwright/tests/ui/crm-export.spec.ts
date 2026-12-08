import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { addMember, bindOwner, createDealership } from '../../support/api';

// CRM-17 / CUS-01: the owner's Export CSV button on the CRM page
// (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md). Each test uses a
// throwaway dealership so the seeded E2E Motors tiers stay untouched.

test.describe.configure({ timeout: 120_000 });
const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

async function openCrmAs(page: Page, token: string) {
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto('/crm');
  await expect(page.getByRole('heading', { name: 'CRM', level: 1 })).toBeVisible(LOAD);
  await expect(page.getByRole('button', { name: 'Add customer' })).toBeVisible();
}

test('CRM-17 / CUS-01 owner exports the customers as a dated CSV download', async ({ page, request, adminApi }) => {
  const dealer = await createDealership(adminApi, 'E2E Export Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const customer = await owner.api.createCustomer();
  await openCrmAs(page, owner.token);

  const button = page.getByRole('button', { name: 'Export CSV' });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toBe(`customers-${new Date().toLocaleDateString('en-CA')}.csv`);
  const bytes = await readFile(await download.path());
  expect([...bytes.subarray(0, 3)], 'UTF-8 byte order mark').toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.subarray(3).toString('utf8');
  expect(text.startsWith('Name,Phone,Email,Address,Notes,Linked vehicles,Created\r\n')).toBe(true);
  expect(text).toContain(customer.email);
  await expect(button).toBeEnabled();
});

test('CRM-17 / CUS-01 a failed export shows an error and the button can be used again', async ({
  page, request, adminApi, allowBrowserErrors,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Export Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  allowBrowserErrors(/customers\/export|status of 403/);
  await page.route('**/api/v1/customers/export', (route) => route.fulfill({
    status: 403, contentType: 'application/json',
    body: JSON.stringify({ code: 'FORBIDDEN', message: 'Only the dealership owner can do this.' }),
  }));
  await openCrmAs(page, owner.token);

  const button = page.getByRole('button', { name: 'Export CSV' });
  await button.click();
  await expect(page.getByText(/^Could not export customers\./)).toBeVisible();
  await expect(button).toBeEnabled();
});

for (const role of ['MANAGER', 'SALES'] as const) {
  test(`CRM-17 / CUS-01 a ${role.toLowerCase()} member sees no Export CSV button`, async ({
    page, request, adminApi,
  }) => {
    const dealer = await createDealership(adminApi, 'E2E Export Dealer');
    const owner = await bindOwner(request, adminApi, dealer.id);
    const member = await addMember(request, adminApi, dealer.id, owner, role);
    const customer = await owner.api.createCustomer();
    await openCrmAs(page, member.token);
    // Wait until the session role and the customer list have loaded, so the absence below is real.
    await expect(page.locator('.header-role')).toHaveText(role === 'MANAGER' ? 'Manager' : 'Sales', LOAD);
    await expect(page.locator('table.table tbody tr', { hasText: customer.email })).toBeVisible(LOAD);
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
  });
}
