import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { expectStatus, meOf, today } from '../../support/api';
import { env } from '../../support/env';

// KPI dashboard (design/21 DASH-01), lead stage history (CRM-16) and workshop settlement (WO-08)
// on the sales report, a custom sales range (DMS-27), printing the sales report (DMS-28), and the
// ad workspace links to the disclaimer and buyer site (AD-14).

test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };

async function fitsPhoneWidth(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

test('DASH-01: the dashboard is first in the menu and shows inventory, sales and lead KPIs', async ({ staffPage: page }) => {
  await page.goto('/dms');
  const menu = page.locator('.side-menu').getByRole('link');
  await expect(menu.first()).toHaveText('Dashboard');
  await menu.first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();

  // CR-C3 replaced the fixed "Sold this month" card with the period selector over the Sales KPIs.
  for (const label of ['In stock', 'Outstanding work orders', 'Workshop cost settled',
    'Vehicles sold', 'Revenue', 'Gross profit', 'Open pipeline', 'Overdue follow-ups', 'Win rate']) {
    await expect(page.getByText(label, { exact: true })).toBeVisible(LOAD);
  }
  await expect(page.getByLabel('Sales period')).toHaveValue('MONTH');
  // SHOP-11: the buyer site opens on the cross-dealership vehicle search, not this dealership's page.
  const buyerSite = page.getByRole('link', { name: 'Open buyer site' });
  await expect(buyerSite).toHaveAttribute('href', '/shop');
  await expect(buyerSite).toHaveAttribute('target', '_blank');
  await page.getByRole('link', { name: 'Full sales report' }).click();
  await expect(page.getByRole('heading', { name: 'Sales report', level: 1 })).toBeVisible();
});

test('CRM-16 / WO-08: the sales report shows stage history and the settled workshop cost', async ({
  staffPage: page, staffApi,
}) => {
  const vehicle = await staffApi.createVehicle();
  const created = await staffApi.post(`/api/v1/vehicles/${vehicle.id}/work-orders`, { task: 'Detail and polish' });
  await expectStatus(created, 201);
  const wo = (await created.json()) as { id: number; task: string; version: number };
  await expectStatus(await staffApi.patch(`/api/v1/work-orders/${wo.id}`, {
    status: 'DONE', task: wo.task, assigneeUsername: null, dueOn: null, cost: 120.5, completionNote: 'Done', version: wo.version,
  }), 200);
  const customer = await staffApi.createCustomer();
  await expectStatus(await staffApi.post('/api/v1/leads', { customerId: customer.id }), 201);

  await page.goto('/reports/sales-funnel');
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible(LOAD);
  const month = new Date().toISOString().slice(0, 7);
  const history = page.getByRole('table', { name: 'Lead stage history' });
  await expect(history).toContainText(month);
  await expect(history.getByRole('columnheader')).toContainText(['Month']);

  await expect(page.getByRole('heading', { name: 'Workshop settlement' })).toBeVisible();
  const byMonth = page.getByRole('table', { name: 'Workshop settlement by month' });
  await expect(byMonth.getByRole('row').filter({ hasText: month })).toHaveCount(1);
  await expect(page.getByRole('table', { name: 'Workshop settlement by assignee' })).toBeVisible();
});

test('DASH-01 / UI: the dashboard and sales report do not scroll sideways at phone width', async ({ staffPage: page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, heading] of [['/dashboard', 'Dashboard'], ['/reports/sales-funnel', 'Sales report']]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible(LOAD);
    await expect(page.getByText(/Loading/)).toHaveCount(0, LOAD);
    expect(await fitsPhoneWidth(page), path).toBe(true);
  }
});

test('AD-14: the ad workspace opens the full disclaimer and links to the buyer site', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle();
  await page.goto(`/ads?vehicleId=${v.id}`);
  await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled(LOAD);
  // The listed-count line above the table repeats the link once this dealership lists any ad.
  await expect(page.getByRole('region', { name: 'Demo publishing' }).getByRole('link', { name: 'buyer site' }))
    .toHaveAttribute('href', /^\/shop\/[a-z0-9-]+$/);
  await page.getByRole('button', { name: 'Read the full disclaimer' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('ROLE / CR-C3: the sales report lists every member who sold a vehicle, including the one leading the dealership', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle({ purchaseCost: 10000, repairCost: 0 });
  await expectStatus(await staffApi.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN',
    soldOn: today(), soldPrice: 12000, version: v.version, buyerName: 'Report Buyer',
  }), 200);

  await page.goto('/reports/sales-funnel');
  await page.getByLabel('Sales period').selectOption('MONTH');
  await expect(page.getByRole('heading', { name: 'Sales for this month' })).toBeVisible(LOAD);

  // The table is not filtered by dealership role: the signed-in member sold this vehicle.
  const table = page.getByRole('table', { name: 'Sales by salesperson' });
  await expect(table).toBeVisible(LOAD);
  // Filtered on the exact name cell: "E2E Staff" is also a prefix of the sales member's name.
  const row = table.getByRole('row')
    .filter({ has: page.getByRole('cell', { name: env.staff.displayName, exact: true }) });
  await expect(row).toHaveCount(1);

  // The dealership is shared with the other specs, which sell as the same member, so the row's
  // own figures are checked for this sale's contribution instead of an exact total.
  const cells = await row.getByRole('cell').allInnerTexts();
  const [, soldCount, revenue] = cells;
  expect(Number(soldCount), 'vehicles sold').toBeGreaterThanOrEqual(1);
  expect(Number(revenue.replace(/[^0-9.]/g, '')), 'revenue includes this sale').toBeGreaterThanOrEqual(12000);
});

test('CR-C3 / DASH-01: the dashboard sales section has the same period selector', async ({ staffPage: page }) => {
  await page.goto('/dashboard');
  const selector = page.getByLabel('Sales period');
  await expect(selector).toBeVisible(LOAD);
  await expect(selector.getByRole('option')).toHaveText(['Today', 'This week', 'This month', 'This year']);

  // Only the Sales KPIs follow the selector; the inventory and lead cards stay put.
  const reloaded = page.waitForResponse((r) =>
    r.url().includes('/api/v1/vehicles/report/sales') && new URL(r.url()).searchParams.get('period') === 'YEAR');
  await selector.selectOption('YEAR');
  expect((await reloaded).status()).toBe(200);
  await expect(page.getByText('In stock', { exact: true })).toBeVisible();
  await expect(page.getByText('Win rate', { exact: true })).toBeVisible();

  // TODAY narrows the sold window to one day, shown as the hint under "Vehicles sold".
  const sameDay = page.waitForResponse((r) =>
    r.url().includes('/api/v1/vehicles/report/sales') && new URL(r.url()).searchParams.get('period') === 'TODAY');
  await selector.selectOption('TODAY');
  expect((await sameDay).status()).toBe(200);
  // The window is today to today; the server computes both dates in UTC, as `today()` does.
  const hint = page.getByText(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
  await expect(hint).toHaveText(`${today()} to ${today()}`, LOAD);
});

test('CR / DASH-01: the sales period selector reloads the period totals', async ({ staffPage: page }) => {
  await page.goto('/reports/sales-funnel');
  const selector = page.getByLabel('Sales period');
  await expect(selector).toBeVisible(LOAD);

  for (const [value, heading] of [['TODAY', 'Sales for today'], ['WEEK', 'Sales for this week'],
    ['MONTH', 'Sales for this month'], ['YEAR', 'Sales for this year']] as const) {
    const reloaded = page.waitForResponse((r) =>
      r.url().includes('/api/v1/vehicles/report/sales') && new URL(r.url()).searchParams.get('period') === value);
    await selector.selectOption(value);
    expect((await reloaded).status()).toBe(200);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible(LOAD);
  }

  // TODAY narrows the window to a single day; the server computes the dates in UTC.
  const sameDay = page.waitForResponse((r) =>
    r.url().includes('/api/v1/vehicles/report/sales') && new URL(r.url()).searchParams.get('period') === 'TODAY');
  await selector.selectOption('TODAY');
  expect((await sameDay).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Sales for today' })).toBeVisible(LOAD);
  // The window is today to today; the server computes both dates in UTC, as `today()` does.
  const hint = page.getByText(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);
  await expect(hint).toHaveText(`${today()} to ${today()}`, LOAD);
});

test('DMS-28 / RPT-PRINT-01: the sales report has an enabled Print button once it has loaded', async ({ staffPage: page }) => {
  await page.goto('/reports/sales-funnel');
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible(LOAD);
  await expect(page.getByRole('button', { name: 'Print' })).toBeEnabled();
  // The print heading stays out of the on-screen page.
  await expect(page.getByText(/^Period: /)).toBeHidden();
});

test('DMS-28 / RPT-PRINT-02: the printout shows the dealership and period without navigation or controls', async ({
  staffPage: page, staffApi,
}) => {
  const me = await meOf(staffApi);
  await page.goto('/reports/sales-funnel');
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible(LOAD);
  const dates = await page.getByText(/^\d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/).first().textContent();

  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.side-menu')).toBeHidden();
  await expect(page.locator('.app-header')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
  await expect(page.getByLabel('Sales period')).toBeHidden();
  await expect(page.locator('.print-only').getByText(me.dealerLegalName ?? 'Dealership', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Period: /)).toHaveText(`Period: This month (${dates})`);
  await expect(page.getByRole('heading', { name: 'Sales report', level: 1 })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Sales by salesperson' })).toBeVisible();

  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('.side-menu')).toBeVisible();
  await expect(page.getByText(/^Period: /)).toBeHidden();
});

test('DMS-28 / RPT-PRINT-03: clicking Print opens the browser print dialog', async ({ staffPage: page }) => {
  await page.addInitScript(() => {
    (window as unknown as { printCalls: number }).printCalls = 0;
    window.print = () => { (window as unknown as { printCalls: number }).printCalls += 1; };
  });
  await page.goto('/reports/sales-funnel');
  const print = page.getByRole('button', { name: 'Print' });
  await expect(print).toBeEnabled(LOAD);
  await print.click();
  expect(await page.evaluate(() => (window as unknown as { printCalls: number }).printCalls)).toBe(1);
});

test('DMS-27 / RPT-06: a custom range on the sales report shows the range heading and its figures', async ({
  staffPage: page, staffApi,
}) => {
  // A random past week keeps this range clear of the other specs' sales.
  const year = 1990 + Math.floor(Math.random() * 30);
  const month = String(1 + Math.floor(Math.random() * 12)).padStart(2, '0');
  const from = `${year}-${month}-10`;
  const to = `${year}-${month}-16`;
  const v = await staffApi.createVehicle({ addedOn: `${year}-${month}-01`, purchaseCost: 10000, repairCost: 0 });
  await expectStatus(await staffApi.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN',
    soldOn: `${year}-${month}-12`, soldPrice: 12000, version: v.version, buyerName: 'Range Buyer',
  }), 200);
  const api = await staffApi.get('/api/v1/vehicles/report/sales', { from, to });
  await expectStatus(api, 200);
  const expected = ((await api.json()) as { period: { soldCount: number } }).period;

  await page.goto('/reports/sales-funnel');
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible(LOAD);
  await page.getByLabel('Sales period').selectOption('CUSTOM');
  await page.getByLabel('From').fill(from);
  await page.getByLabel('To', { exact: true }).fill(to);
  const loaded = page.waitForResponse((r) => r.url().includes('/api/v1/vehicles/report/sales')
    && new URL(r.url()).searchParams.get('from') === from && new URL(r.url()).searchParams.get('to') === to);
  await page.getByRole('button', { name: 'Apply' }).click();
  expect((await loaded).status()).toBe(200);

  await expect(page.getByRole('heading', { name: `Sales from ${from} to ${to}` })).toBeVisible(LOAD);
  const sold = page.locator('.card').filter({ has: page.getByText('Vehicles sold', { exact: true }) });
  await expect(sold.locator('strong')).toHaveText(String(expected.soldCount));
  await expect(sold).toContainText(`${from} to ${to}`);
  await expect(page.getByRole('table', { name: 'Sales by salesperson' })).toBeVisible();
});

test('DMS-27 / RPT-07: a refused range shows the reason and keeps the rest of the sales report', async ({ staffPage: page }) => {
  await page.goto('/reports/sales-funnel');
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible(LOAD);
  await page.getByLabel('Sales period').selectOption('CUSTOM');
  await page.getByLabel('From').fill('2026-12-14');
  await page.getByLabel('To', { exact: true }).fill('2026-12-01');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('alert')).toContainText('The From date must be on or before the To date.', LOAD);
  await expect(page.getByRole('heading', { name: 'Sales for this month' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stage history' })).toBeVisible();
  // The dashboard keeps only the presets.
  await page.goto('/dashboard');
  await expect(page.getByLabel('Sales period').getByRole('option'))
    .toHaveText(['Today', 'This week', 'This month', 'This year'], LOAD);
});
