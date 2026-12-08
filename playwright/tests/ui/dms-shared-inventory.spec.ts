import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { apiLogin } from '../../support/api';
import { env } from '../../support/env';

// DMS-21 (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md): an Owner
// or Manager switches the DMS page between My inventory and Other dealerships. The second view is
// read only, with a Dealership column, a dealership filter, the search box and the status filter;
// its only row action is View. A Sales member never sees the switch.

const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

async function signInAs(page: Page, request: APIRequestContext, account: { username: string; password: string }) {
  const login = await apiLogin(request, account.username, account.password);
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, login.accessToken] as const);
}

async function openDms(page: Page) {
  await page.goto('/dms');
  await expect(page.getByRole('heading', { name: 'DMS', exact: true })).toBeVisible(LOAD);
}

test('DMS-21 / INV-01: a manager switches to Other dealerships and sees the rival\'s vehicles read only', async ({
  page, request, staffApi, rivalApi,
}) => {
  const rivalInStock = await rivalApi.createVehicle({ listPrice: 21500 });
  const rivalSold = await rivalApi.sellVehicle(await rivalApi.createVehicle());
  const own = await staffApi.createVehicle();
  await signInAs(page, request, env.manager);
  await openDms(page);

  const tabs = page.locator('.tab-bar');
  await expect(tabs.getByRole('button')).toHaveText(['My inventory', 'Other dealerships']);
  await tabs.getByRole('button', { name: 'Other dealerships' }).click();
  await expect(tabs.getByRole('button', { name: 'Other dealerships' })).toHaveClass(/active/);
  // Read only: nothing to add in the shared view.
  await expect(page.getByRole('button', { name: 'Add vehicle' })).toHaveCount(0);
  await expect(page.locator('.page thead')).toContainText('Dealership');

  // The dealership filter offers other dealerships, never the caller's own.
  const dealerFilter = page.getByLabel('Dealership', { exact: true });
  await expect(dealerFilter.locator('option', { hasText: env.dealerB.legalName })).toHaveCount(1);
  await expect(dealerFilter.locator('option', { hasText: new RegExp(`^${env.dealerA.legalName}$`) })).toHaveCount(0);

  const search = page.getByPlaceholder('Search VIN, stock #, make or model');
  await search.fill(rivalInStock.vin);
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.locator('.page tbody tr', { hasText: rivalInStock.vin });
  await expect(row).toHaveCount(1, LOAD);
  await expect(row).toContainText(env.dealerB.legalName);
  await expect(row).toContainText('In stock');
  // View is the only row action: no edit, sell, delete, share, ad or photo action.
  await expect(row.getByRole('button')).toHaveText(['View']);

  // The status filter narrows to sold vehicles.
  await page.getByLabel('Status', { exact: true }).selectOption('SOLD');
  await expect(page.getByText('No vehicles at other dealerships match.')).toBeVisible(LOAD);
  await search.fill(rivalSold.vin);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('.page tbody tr', { hasText: rivalSold.vin })).toContainText('Sold', LOAD);

  // The caller's own vehicle is never listed among other dealerships.
  await page.getByRole('button', { name: 'Reset' }).click();
  await search.fill(own.vin);
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('No vehicles at other dealerships match.')).toBeVisible(LOAD);

  // View hands the row to the read-only pop-up (DMS-22).
  await search.fill(rivalInStock.vin);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('.page tbody tr', { hasText: rivalInStock.vin }).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('dialog')).toBeVisible(LOAD);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Back on My inventory the own actions return.
  await tabs.getByRole('button', { name: 'My inventory' }).click();
  await expect(page.getByRole('button', { name: 'Add vehicle' })).toBeVisible();
});

test('DMS-21 / INV-01: the owner also gets the switch', async ({ page, request }) => {
  await signInAs(page, request, env.owner);
  await openDms(page);
  await expect(page.locator('.tab-bar').getByRole('button', { name: 'Other dealerships' })).toBeVisible();
});

test('DMS-21 / INV-02: a sales member does not see the switch', async ({ page, request }) => {
  await signInAs(page, request, env.sales);
  await openDms(page);
  await expect(page.getByRole('button', { name: 'Add vehicle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Other dealerships' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'My inventory' })).toHaveCount(0);
});
