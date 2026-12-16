import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { apiLogin, expectStatus, today, type Api, type Vehicle } from '../../support/api';
import { env } from '../../support/env';

// DMS-24 and DMS-25 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md): the
// sell pop-up shows the HST and the customer's total as the price is typed, a sold vehicle shows
// both, and the owner or a manager returns a sold vehicle to inventory with a reason that stays in
// the vehicle's Sale returns. A sales member has no return action.

test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

async function signInAs(page: Page, request: APIRequestContext, account: { username: string; password: string }) {
  const login = await apiLogin(request, account.username, account.password);
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, login.accessToken] as const);
}

async function openRow(page: Page, vin: string): Promise<Locator> {
  await page.goto('/dms');
  await page.getByPlaceholder('Search VIN, stock #, make or model').fill(vin);
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: vin, exact: true }) });
  await expect(row).toHaveCount(1, LOAD);
  return row;
}

function field(scope: Locator, label: string | RegExp) {
  return scope.locator('.form-item', { has: scope.page().getByText(label, { exact: true }) });
}

async function sellByApi(api: Api, v: Vehicle, soldPrice: number) {
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN', soldOn: today(), soldPrice, version: v.version, buyerName: 'E2E Walk-in Buyer' });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle;
}

test('DMS-24 / SALE-01: the sell pop-up shows HST and the total cost for the customer', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle();
  const row = await openRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = page.locator('.dialog').filter({ hasText: `Sell ${v.modelYear} ${v.make} ${v.model} · VIN ${v.vin}` });
  await expect(dialog).toBeVisible();
  // The dealership's 13% is the rate the pop-up starts on (DMS-32).
  await expect(dialog.getByRole('combobox', { name: 'Tax rate' })).toHaveValue('0.13', LOAD);

  await dialog.getByLabel('Sold price').fill('25000');
  await expect(dialog.getByLabel('HST amount')).toHaveText('$3,250.00');
  await expect(dialog.getByLabel('Total cost for customer')).toHaveText('$28,250.00');

  await field(dialog, 'Sold date').locator('input').fill(today());
  await dialog.getByLabel('Sold with title').selectOption('CLEAN');
  await dialog.getByLabel('Buyer', { exact: true }).selectOption('OTHER');
  await dialog.getByLabel('Buyer name').fill('Walk-in Buyer');
  const sold = page.waitForResponse((r) => r.url().includes(`/api/v1/vehicles/${v.id}/sell`) && r.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  const body = await (await sold).json();
  expect(body).toMatchObject({ soldPrice: 25000, soldHst: 3250, soldTotal: 28250 });

  await row.getByRole('button', { name: 'Edit' }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(field(drawer, 'HST (13%)')).toContainText('$3,250.00', LOAD);
  await expect(field(drawer, 'Total paid by customer')).toContainText('$28,250.00');
});

test('DMS-25 / RETURN-01: a manager returns a sold vehicle with a reason, shown in its sale returns', async ({
  page, request, staffApi,
}) => {
  const v = await sellByApi(staffApi, await staffApi.createVehicle(), 19000);
  await signInAs(page, request, env.manager);
  const row = await openRow(page, v.vin);
  await row.getByRole('button', { name: 'Edit' }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await drawer.getByRole('button', { name: 'Return to inventory' }).click();

  const dialog = page.locator('.dialog').filter({ hasText: `Return ${v.modelYear} ${v.make} ${v.model} to inventory` });
  const confirm = dialog.getByRole('button', { name: 'Return to inventory' });
  await confirm.click();
  await expect(dialog.getByText('Choose why the vehicle is coming back')).toBeVisible();
  await dialog.getByLabel('Return reason').selectOption({ label: 'Other' });
  await confirm.click();
  await expect(dialog.getByText('Describe the reason')).toBeVisible();

  await dialog.getByLabel('Return reason').selectOption({ label: 'Customer return' });
  await dialog.getByLabel('Note').fill('Changed their mind within the cooling-off week');
  const returned = page.waitForResponse((r) => r.url().includes(`/api/v1/vehicles/${v.id}/return-to-inventory`));
  await confirm.click();
  expect((await returned).status()).toBe(204);

  await expect(drawer.getByText('Vehicle returned to inventory.')).toBeVisible(LOAD);
  await expect(field(drawer, 'Status')).toContainText('In stock');
  const history = drawer.getByRole('region', { name: 'Sale returns' });
  await expect(history).toContainText('Customer return: Changed their mind within the cooling-off week', LOAD);
  await expect(history).toContainText(`by ${env.manager.username}`);
  await expect(history).toContainText('$19,000.00 + HST (13%) $2,470.00');
  await expect(drawer.getByRole('button', { name: 'Mark as sold' })).toBeVisible();
  expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');
});

test('DMS-25 / RETURN-04: a sales member has no return action', async ({ page, request, staffApi }) => {
  const v = await sellByApi(staffApi, await staffApi.createVehicle(), 17000);
  await signInAs(page, request, env.staff2);
  const row = await openRow(page, v.vin);
  await row.getByRole('button', { name: 'Edit' }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(field(drawer, 'HST (13%)')).toContainText('$2,210.00', LOAD);
  await expect(drawer.getByRole('button', { name: 'Return to inventory' })).toHaveCount(0);
});
