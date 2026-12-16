import { type Locator, type Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { addMember, apiLogin, bindOwner, createDealership, expectStatus, today, type Api, type Vehicle } from '../../support/api';
import { env } from '../../support/env';

// DMS-35 and DMS-37
// (requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md, decisions 2 and 9):
// Deal lists the dealership's sold vehicles in the DMS layout, drawing the vehicle and the sale
// from the DMS and the buyer from the CRM. The Owner and Managers correct the sell title and the
// sell condition in the row; a Sales member reads them.

const LOAD = { timeout: 15000 };
const TOKEN_KEY = 'dealerops.accessToken';

async function openDeals(page: Page) {
  await page.goto(`${env.webUrl}/deals`);
  await expect(page.getByRole('heading', { name: 'Deals', level: 1 })).toBeVisible(LOAD);
}

function dealRow(page: Page, vin: string): Locator {
  return page.locator('tbody tr').filter({ hasText: vin });
}

/** Sells a vehicle with a named fee, a chosen rate and a sell title and condition of its own. */
async function sellForDeal(api: Api, v: Vehicle, overrides: Record<string, unknown> = {}) {
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn: today(), soldPrice: 20000, version: v.version, buyerName: 'E2E Deal Buyer',
    titleStatus: 'CLEAN', conditionCode: 'CERTIFIED', hstRate: 0.13,
    fees: [{ name: 'Extended warranty', amount: 499 }],
    ...overrides,
  });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle;
}

test('DMS-35 / DEAL-01: only sold vehicles are listed, with the sale and the buyer', async ({
  staffPage: page, staffApi,
}) => {
  const buyer = await staffApi.createCustomer();
  const inStock = await staffApi.createVehicle();
  const vehicle = await staffApi.createVehicle({ conditionCode: 'AS_IS', titleStatus: 'AS_IS' });
  await sellForDeal(staffApi, vehicle, { buyerName: null, buyerCustomerId: buyer.id });

  await openDeals(page);
  const search = page.getByPlaceholder('Search VIN, stock #, make or model');
  await search.fill(vehicle.vin);
  await expect(dealRow(page, vehicle.vin)).toBeVisible(LOAD);
  // The in-stock vehicle never appears: a deal exists once the sale is recorded.
  await expect(dealRow(page, inStock.vin)).toHaveCount(0);

  const row = dealRow(page, vehicle.vin);
  // Bought AS_IS, sold CERTIFIED with a CLEAN title: both sides are shown side by side.
  await expect(row).toContainText('As is');
  await expect(row.getByLabel(`Sold with title for ${vehicle.vin}`)).toHaveValue('CLEAN');
  await expect(row.getByLabel(`Sold in condition for ${vehicle.vin}`)).toHaveValue('CERTIFIED');
  // The buyer comes from the CRM and links back to it.
  await expect(row.getByRole('link', { name: buyer.name })).toHaveAttribute('href', `/crm?customerId=${buyer.id}`);
  // 20,000 + 499 = 20,499 × 13% = 2,664.87; total 23,163.87.
  await expect(row).toContainText('$2,664.87');
  await expect(row).toContainText('$23,163.87');
  await expect(row.getByRole('link', { name: 'Invoice' })).toHaveAttribute('href', `/dms/${vehicle.id}/invoice`);
  await expect(row.getByRole('link', { name: 'Bill of sale' })).toHaveAttribute('href', `/dms/${vehicle.id}/bill-of-sale`);
});

test('DMS-35 / DEAL-02: the rows-per-page choice reloads from the server', async ({ staffPage: page, staffApi }) => {
  await sellForDeal(staffApi, await staffApi.createVehicle());
  await openDeals(page);

  const perPage = page.getByLabel('Rows per page');
  const sizes = await perPage.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(sizes).toEqual(['10', '50', '100']);
  const reloaded = page.waitForRequest((r) => r.url().includes('/api/v1/vehicles') && r.url().includes('size=50'));
  await perPage.selectOption('50');
  await reloaded;
});

test('DMS-35 / DMS-37 / DEAL-03: the sell-title filter narrows on the server', async ({ staffPage: page, staffApi }) => {
  const clean = await staffApi.createVehicle();
  const salvage = await staffApi.createVehicle();
  await sellForDeal(staffApi, clean, { titleStatus: 'CLEAN' });
  await sellForDeal(staffApi, salvage, { titleStatus: 'SALVAGE' });

  await openDeals(page);
  // The filter is a request parameter, not a trim of the page already loaded.
  const filtered = page.waitForRequest((r) => r.url().includes('/api/v1/vehicles') && r.url().includes('soldTitle=SALVAGE'));
  await page.getByLabel('Sold with title', { exact: true }).selectOption('SALVAGE');
  await filtered;
  await expect(dealRow(page, salvage.vin)).toBeVisible(LOAD);
  await expect(dealRow(page, clean.vin)).toHaveCount(0);

  const byCondition = page.waitForRequest((r) => r.url().includes('soldCondition=CERTIFIED'));
  await page.getByLabel('Sold with title', { exact: true }).selectOption('');
  await page.getByLabel('Sold in condition', { exact: true }).selectOption('CERTIFIED');
  await byCondition;
});

test('DMS-37 / DEAL-04: the owner corrects the sell title in the row; a sales member only reads it', async ({
  browser, request, adminApi,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Deal Page');
  const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.deal.owner');
  const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.deal.sales');
  const v = await owner.api.createVehicle();
  await sellForDeal(owner.api, v, { titleStatus: 'CLEAN' });

  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const ownerLogin = await apiLogin(request, owner.username, owner.password);
  await ownerPage.addInitScript(([k, t]) => window.sessionStorage.setItem(k, t), [TOKEN_KEY, ownerLogin.accessToken] as const);
  await openDeals(ownerPage);
  const row = dealRow(ownerPage, v.vin);
  const select = row.getByLabel(`Sold with title for ${v.vin}`);
  await expect(select).toHaveValue('CLEAN', LOAD);
  const saved = ownerPage.waitForResponse((r) => r.url().includes(`/sold-title`) && r.request().method() === 'PATCH');
  await select.selectOption('REBUILT');
  expect((await (await saved).json()).soldTitleStatus).toBe('REBUILT');
  // Every row's selects are disabled while a correction is in flight and usable again once it
  // settles, so two corrections can never overlap (the simple guard chosen over per-row state).
  await expect(select).toBeEnabled(LOAD);
  await ownerContext.close();

  const salesContext = await browser.newContext();
  const salesPage = await salesContext.newPage();
  const salesLogin = await apiLogin(request, sales.username, sales.password);
  await salesPage.addInitScript(([k, t]) => window.sessionStorage.setItem(k, t), [TOKEN_KEY, salesLogin.accessToken] as const);
  await openDeals(salesPage);
  const salesRow = dealRow(salesPage, v.vin);
  await expect(salesRow).toContainText('Rebuilt', LOAD);
  await expect(salesRow.getByLabel(`Sold with title for ${v.vin}`)).toHaveCount(0);
  await salesContext.close();
});

test('CRM-22 / TD-06: a test drive leaves the car sellable to someone else', async ({ staffPage: page, staffApi }) => {
  const driver = await staffApi.createCustomer();
  const v = await staffApi.createVehicle();
  await staffApi.recordTestDrive(v.id, driver.id);

  // The DMS Sold to column stays empty while the car is in stock: a test drive is not a buyer.
  await page.goto(`${env.webUrl}/dms`);
  await page.getByPlaceholder('Search VIN, stock #, make or model').fill(v.vin);
  const row = page.locator('tbody tr').filter({ hasText: v.vin });
  await expect(row).toBeVisible(LOAD);
  await expect(row).not.toContainText(driver.name);

  // The drawer lists the drive and the car is still free to sell to anybody.
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(drawer.getByRole('heading', { name: 'Test drives' })).toBeVisible(LOAD);
  await expect(drawer.getByRole('link', { name: driver.name })).toBeVisible();

  const buyer = await staffApi.createCustomer();
  const sold = await sellForDeal(staffApi, await staffApi.getVehicle(v.id),
    { buyerName: null, buyerCustomerId: buyer.id });
  expect(sold.linkedCustomer?.id).toBe(buyer.id);
});
