import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { apiLogin, expectStatus, uniqueSuffix } from '../../support/api';
import { env } from '../../support/env';

// CRM-20 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md): every CRM row has
// a View action that opens a read-only pop-up with the customer's full information: contact
// details, status, notes, linked vehicles, leads and, for the owner only, the ID documents.

test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

async function openView(page: Page, email: string) {
  await page.goto('/crm');
  await page.getByPlaceholder('Name / Email / Phone').fill(email);
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.locator('table.table tbody tr', { hasText: email });
  await expect(row).toHaveCount(1, LOAD);
  await row.getByRole('button', { name: 'View' }).click();
}

test('CRM-20 / CRM-05: the owner views a customer\'s full information and closes the pop-up', async ({
  staffPage: page, staffApi,
}) => {
  const customer = await staffApi.createCustomer({
    status: 'PURCHASED', notes: `Prefers email ${uniqueSuffix()}`, homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB`,
  });
  const vehicle = await staffApi.createVehicle({ make: 'Subaru', model: 'Outback', modelYear: 2022 });
  await expectStatus(await staffApi.put(`/api/v1/customers/${customer.id}/vehicles/${vehicle.id}`), 200);
  await expectStatus(await staffApi.post('/api/v1/leads', { customerId: customer.id, vehicleId: vehicle.id }), 201);

  await openView(page, customer.email);
  const dialog = page.getByRole('dialog', { name: customer.name });
  await expect(dialog).toBeVisible(LOAD);
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  for (const text of [customer.email, customer.phone, customer.homeAddress, (customer as { notes?: string }).notes!, 'Purchased']) {
    await expect(dialog).toContainText(text);
  }
  await expect(dialog.getByRole('link', { name: '2022 Subaru Outback' }).first()).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Leads' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: /New · 2022 Subaru Outback/ })).toBeVisible();
  // The owner sees the ID document list (empty here), never the owner-only note.
  await expect(dialog).toContainText('No ID documents.');
  // Read only: no inputs in the pop-up.
  await expect(dialog.locator('input, textarea, select')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Edit from the pop-up opens the customer in the drawer.
  await page.locator('table.table tbody tr', { hasText: customer.email }).getByRole('button', { name: 'View' }).click();
  await page.getByRole('dialog', { name: customer.name }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog', { name: 'Customer' }).getByLabel('Name', { exact: true })).toHaveValue(customer.name);
});

test('CRM-20 / CRM-04: a sales member sees the pop-up without the ID documents', async ({ page, request, staffApi }) => {
  const customer = await staffApi.createCustomer({ status: 'TEST_DRIVE', homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });
  const login = await apiLogin(request, env.staff2.username, env.staff2.password);
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, login.accessToken] as const);

  await openView(page, customer.email);
  const dialog = page.getByRole('dialog', { name: customer.name });
  await expect(dialog).toContainText('Test drive', LOAD);
  await expect(dialog).toContainText('No linked vehicles.');
  await expect(dialog).toContainText('Only the owner can view uploaded ID documents.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});
