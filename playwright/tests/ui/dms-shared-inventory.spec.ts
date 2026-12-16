import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { addMember, apiLogin, bindOwner, createDealership } from '../../support/api';
import { env } from '../../support/env';

// DMS-21 (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md): an Owner
// or Manager switches the DMS page between My inventory and Other dealerships. The second view is
// read only, with a dealership filter, the search box, the status filter and a rows-per-page
// choice (DMS-36; the Dealership column was dropped with it);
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
  // DMS-36: the owning dealership is not a column; the filter above the table names it and the
  // View pop-up carries its contact card.
  await expect(page.locator('.page thead')).not.toContainText('Dealership');

  // DMS-36: the list offers 10, 50 or 100 rows a page, and each choice reloads from the server.
  const perPage = page.getByLabel('Rows per page');
  const sizes = await perPage.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(sizes).toEqual(['10', '50', '100']);
  for (const size of ['50', '100']) {
    const reloaded = page.waitForRequest((r) => r.url().includes('/api/v1/vehicles/shared') && r.url().includes(`size=${size}`));
    await perPage.selectOption(size);
    await reloaded;
  }
  await perPage.selectOption('10');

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

// DMS-26 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md): on the Team page
// the owner or a manager ticks "Other dealerships' inventory" for a sales member; that member then
// gets the DMS switch. Owners and managers show "Always". A throwaway dealership keeps the seeded
// sales member restricted.
test('DMS-26 / INV-06: the owner allows a sales member on the Team page, who then gets the switch', async ({
  page, browser, request, adminApi,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Shared Grant UI');
  const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.grantui.owner');
  const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.grantui.sales');

  await signInAs(page, request, owner);
  await page.goto('/team');
  // The owner lands on Join requests; the access column is on Members.
  await page.locator('.tab-bar').getByRole('button', { name: 'Members', exact: true }).click();
  // Match the username cell exactly: the sales row also names the owner as its approver.
  const ownerRow = page.locator('table.table tbody tr')
    .filter({ has: page.getByRole('cell', { name: owner.username, exact: true }) });
  await expect(ownerRow).toContainText('Always', LOAD);
  const box = page.getByLabel(`Let ${sales.displayName} see other dealerships' inventory`);
  await expect(box).not.toBeChecked(LOAD);
  const saved = page.waitForResponse((r) => r.url().endsWith('/shared-inventory') && r.request().method() === 'PUT');
  // The box shows the saved state, so it turns on only after the PUT and reload: click, then wait.
  await box.click();
  expect((await saved).status()).toBe(204);
  await expect(box).toBeChecked(LOAD);

  const salesContext = await browser.newContext();
  const salesPage = await salesContext.newPage();
  await signInAs(salesPage, request, sales);
  await openDms(salesPage);
  await salesPage.locator('.tab-bar').getByRole('button', { name: 'Other dealerships' }).click();
  await expect(salesPage.locator('.page thead')).toContainText('Year Make Model', LOAD);
  await expect(salesPage.locator('.page thead')).not.toContainText('Dealership');
  await salesContext.close();
});
