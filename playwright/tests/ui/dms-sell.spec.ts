import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { type Api, type Vehicle, expectStatus } from '../../support/api';

// Selling a vehicle on /dms: the separate sell action (UI-23, DMS-10), the sold lock in the edit
// drawer (UI-24, DMS-11), no second sale (DMS-12), profit (DMS-16), and the open work-order block
// (design/21 WO-05, contract §4.5 WORK_ORDERS_OPEN).

/** Local yyyy-mm-dd, offset by whole days; the app compares sold dates against the local date. */
function localDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const SOLD_ON = localDate(-1);

// The shared local stack is slow under parallel runs; allow for slow list loads.
test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };

async function openDmsRow(page: Page, vin: string): Promise<Locator> {
  await page.goto('/dms');
  await page.getByPlaceholder('Search VIN, stock #, make or model').fill(vin);
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: vin, exact: true }) });
  await expect(row).toHaveCount(1, LOAD);
  return row;
}

/** The sell confirm dialog (ConfirmDialog renders a plain .dialog with the title as header). */
function sellDialog(page: Page, v: Vehicle) {
  return page.locator('.dialog').filter({ hasText: `Sell ${v.modelYear} ${v.make} ${v.model} · VIN ${v.vin}` });
}

function field(scope: Locator, label: string) {
  return scope.locator('.form-item', { has: scope.page().getByText(label, { exact: true }) });
}

async function fillSale(dialog: Locator, soldOn: string, soldPrice: string) {
  await field(dialog, 'Sold date').locator('input').fill(soldOn);
  await field(dialog, 'Sold price').locator('input').fill(soldPrice);
  // The sell title is required since DMS-31; a test that cares about it sets its own after this.
  await dialog.getByLabel('Sold with title').selectOption('CLEAN');
}

/** Adds one of the dealer's own fee lines to the open sell dialog (DMS-33). */
async function addFee(dialog: Locator, name: string, amount: string, index = 0) {
  await dialog.getByRole('button', { name: 'Add fee' }).click();
  await dialog.getByLabel(`Fee ${index + 1} name`).fill(name);
  await dialog.getByLabel(`Fee ${index + 1} amount`).fill(amount);
}

/** A sale needs a buyer (CR D8): "Other (not in CRM)" plus a typed name is the smallest choice. */
async function chooseOtherBuyer(dialog: Locator, name = 'Walk-in Buyer') {
  await dialog.getByLabel('Buyer', { exact: true }).selectOption('OTHER');
  await dialog.getByLabel('Buyer name').fill(name);
}

function isSellRequest(url: string, method: string, id: number) {
  return method === 'POST' && url.includes(`/api/v1/vehicles/${id}/sell`);
}

/** Sells a vehicle through the API, naming the "Other" buyer every sale now needs (CR-D8). */
async function sellForTest(api: Api, v: Vehicle, soldPrice: number, soldOn = SOLD_ON) {
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn, soldPrice, version: v.version, buyerName: 'E2E Walk-in Buyer', titleStatus: 'CLEAN',
  });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle;
}

async function expectInStock(api: Api, id: number) {
  const v = await api.getVehicle(id);
  expect(v.status).toBe('IN_STOCK');
  // Null fields may be omitted from the response.
  expect(v.soldOn ?? null).toBeNull();
  expect(v.soldPrice ?? null).toBeNull();
}

test('UI-23 DMS-10: Sell from the list needs both date and price before it sells', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle();
  const row = await openDmsRow(page, v.vin);

  const sellCalls: string[] = [];
  page.on('request', (r) => { if (isSellRequest(r.url(), r.method(), v.id)) sellCalls.push(r.url()); });

  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await expect(dialog).toBeVisible();
  await expect(field(dialog, 'Sold date').locator('input')).toHaveValue('');
  await expect(field(dialog, 'Sold price').locator('input')).toHaveValue('');
  const confirm = dialog.getByRole('button', { name: 'Confirm sale' });
  const pairError = dialog.getByText('Sold date and price are required together');

  // Neither value.
  await confirm.click();
  await expect(pairError).toBeVisible();

  // Date only.
  await fillSale(dialog, SOLD_ON, '');
  await confirm.click();
  await expect(pairError).toBeVisible();

  // Price only.
  await fillSale(dialog, '', '18900');
  await confirm.click();
  await expect(pairError).toBeVisible();

  await expect(dialog).toBeVisible();
  expect(sellCalls, 'no sell request is sent while the pair is incomplete').toEqual([]);
  await expectInStock(staffApi, v.id);
  await expect(row.getByRole('status')).toHaveText('In stock', LOAD);

  // Both values and a buyer: the sale goes through.
  await fillSale(dialog, SOLD_ON, '18900');
  await chooseOtherBuyer(dialog);
  const sold = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await confirm.click();
  const res = await sold;
  expect(res.status(), await res.text()).toBe(200);
  expect(res.request().postDataJSON()).toMatchObject({
    soldOn: SOLD_ON, soldPrice: 18900, version: v.version, buyerCustomerId: null, buyerName: 'Walk-in Buyer',
  });

  await expect(dialog).toBeHidden();
  await expect(row.getByRole('status')).toHaveText('Sold', LOAD);
  // DMS-12: a sold row offers no Sell action.
  await expect(row.getByRole('button', { name: 'Sell', exact: true })).toHaveCount(0);

  const after = await staffApi.getVehicle(v.id);
  expect(after.status).toBe('SOLD');
  expect(after.soldOn).toBe(SOLD_ON);
  expect(Number(after.soldPrice)).toBe(18900);
});

test('UI-23: "Mark as sold" in the edit drawer opens the confirm dialog and sells', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle();
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(drawer).toBeVisible();

  // Sold date and price are not editable fields of the vehicle form (DMS-02): an in-stock
  // vehicle shows them as read-only "Not sold" rows.
  await expect(field(drawer, 'Sold date')).toContainText('Not sold');
  await expect(field(drawer, 'Sold date').locator('input')).toHaveCount(0);
  await expect(field(drawer, 'Sold price')).toContainText('Not sold');
  await expect(field(drawer, 'Sold price').locator('input')).toHaveCount(0);

  await drawer.getByRole('button', { name: 'Mark as sold' }).click();
  const dialog = sellDialog(page, v);
  await expect(dialog).toBeVisible();

  // Price without date is rejected client-side.
  await fillSale(dialog, '', '21000.50');
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(dialog.getByText('Sold date and price are required together')).toBeVisible();
  await expectInStock(staffApi, v.id);

  await fillSale(dialog, SOLD_ON, '21000.50');
  await chooseOtherBuyer(dialog);
  const sold = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  expect((await sold).status()).toBe(200);

  await expect(dialog).toBeHidden();
  await expect(drawer).toBeHidden();
  await expect(row.getByRole('status')).toHaveText('Sold', LOAD);
  const after = await staffApi.getVehicle(v.id);
  expect(after.status).toBe('SOLD');
  expect(Number(after.soldPrice)).toBe(21000.5);
});

test('UI-24 DMS-11 DMS-12 DMS-16: a sold vehicle opens read-only with sale facts and profit', async ({ staffPage: page, staffApi }) => {
  // Profit = 18900 - 14200 - 800 = 3900.
  const created = await staffApi.createVehicle({ purchaseCost: 14200, repairCost: 800 });
  const v = await sellForTest(staffApi, created, 18900);

  const row = await openDmsRow(page, v.vin);
  await expect(row.getByRole('status')).toHaveText('Sold', LOAD);
  await expect(row.getByRole('button', { name: 'Sell', exact: true })).toHaveCount(0);

  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(drawer).toBeVisible();

  // Every locked purchase field is disabled (DMS-11 list).
  for (const label of ['Make', 'Model', 'Model year', 'VIN', 'Purchase cost', 'Added on', 'Repair cost', 'Carfax URL', 'Source']) {
    const control = field(drawer, label).locator('input, select');
    await expect(control, `${label} is locked after sale`).toHaveCount(1);
    await expect(control, `${label} is locked after sale`).toBeDisabled();
  }
  await expect(field(drawer, 'VIN').locator('input')).toHaveValue(v.vin);
  await expect(field(drawer, 'Purchase cost').locator('input')).toHaveValue(/^14200(\.0+)?$/);
  // Condition stays editable after sale (only the purchase fields are locked).
  await expect(field(drawer, 'Condition').locator('select')).toBeEnabled();

  // No second sale (DMS-12).
  await expect(drawer.getByRole('button', { name: 'Mark as sold' })).toHaveCount(0);

  // Sale facts and profit (DMS-16).
  await expect(field(drawer, 'Sold date')).toContainText(SOLD_ON);
  await expect(field(drawer, 'Sold price')).toContainText('$18,900.00');
  await expect(field(drawer, 'Profit (sale before HST − purchase cost − repair cost)')).toContainText('$3,900.00');
  await expect(field(drawer, 'Status')).toContainText('Sold');
});

test('DMS-12: confirming a sale that another session already made shows SOLD_LOCKED', async ({ staffPage: page, staffApi, staff2Api, allowBrowserErrors }) => {
  allowBrowserErrors(/409|Conflict/i);
  const v = await staffApi.createVehicle();
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await expect(dialog).toBeVisible();

  // A colleague sells it while the dialog is open; the stale dialog must not sell it twice.
  await sellForTest(staff2Api, v, 17000);

  await fillSale(dialog, SOLD_ON, '19999');
  await chooseOtherBuyer(dialog);
  const attempt = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  const res = await attempt;
  expect(res.status()).toBe(409);
  expect(['SOLD_LOCKED', 'VERSION_CONFLICT']).toContain((await res.json()).code);

  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.danger-text')).toBeVisible();
  const after = await staffApi.getVehicle(v.id);
  expect(Number(after.soldPrice), 'the first sale is kept').toBe(17000);
});

test('WO-05: a vehicle with an open work order cannot be sold and the user is told why', async ({ staffPage: page, staffApi, allowBrowserErrors }) => {
  allowBrowserErrors(/409|Conflict/i);
  const v = await staffApi.createVehicle();
  const wo = await staffApi.post(`/api/v1/vehicles/${v.id}/work-orders`, { task: 'Replace front brake pads' });
  await expectStatus(wo, 201);

  const row = await openDmsRow(page, v.vin);
  // WO-07: the list shows the open work-order count.
  await expect(row.getByRole('cell', { name: '1', exact: true })).toBeVisible();

  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await fillSale(dialog, SOLD_ON, '18900');
  await chooseOtherBuyer(dialog);
  const attempt = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  const res = await attempt;
  expect(res.status()).toBe(409);
  expect((await res.json()).code).toBe('WORK_ORDERS_OPEN');

  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Finish or cancel open work orders before selling')).toBeVisible();
  await expectInStock(staffApi, v.id);

  // Closing the dialog leaves the vehicle in stock with its Sell action.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole('status')).toHaveText('In stock', LOAD);
  await expect(row.getByRole('button', { name: 'Sell', exact: true })).toBeVisible();
});

test('DMS-10 / CRM-05: the sale can name its buyer, which links the vehicle to that CRM customer', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle();
  const buyer = await staffApi.createCustomer();
  const row = await openDmsRow(page, v.vin);

  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await fillSale(dialog, SOLD_ON, '19500');
  const buyerSelect = dialog.getByLabel('Buyer', { exact: true });
  await expect(buyerSelect).toHaveValue('');
  await buyerSelect.selectOption(String(buyer.id));

  // CR-D8: the sale itself links the CRM buyer, so no separate link request is sent.
  let linkCalls = 0;
  page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes('/api/v1/customers/')) linkCalls++; });
  const sell = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  const res = await sell;
  expect(res.status(), await res.text()).toBe(200);
  expect(res.request().postDataJSON()).toMatchObject({ buyerCustomerId: buyer.id, buyerName: null });
  await expect(dialog).toBeHidden();
  expect(linkCalls, 'the sale links the buyer; the UI does not call the link endpoint').toBe(0);

  const sold = await staffApi.getVehicle(v.id);
  expect(sold.status).toBe('SOLD');
  expect(sold.linkedCustomer?.id).toBe(buyer.id);
});

test('CR-D8 / DMS-10: a sale without a buyer is refused; Other with a typed name sells it unlinked', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle();
  const row = await openDmsRow(page, v.vin);

  const sellCalls: string[] = [];
  page.on('request', (r) => { if (isSellRequest(r.url(), r.method(), v.id)) sellCalls.push(r.url()); });

  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await fillSale(dialog, SOLD_ON, '19500');

  // No buyer chosen at all.
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(dialog.getByText('Choose the buyer: a CRM customer, a new customer, or Other')).toBeVisible();

  // "Other" chosen but the name left blank.
  await dialog.getByLabel('Buyer', { exact: true }).selectOption('OTHER');
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(dialog.getByText('Enter the buyer name')).toBeVisible();
  expect(sellCalls, 'no sale is sent while the buyer is missing').toEqual([]);
  await expectInStock(staffApi, v.id);

  await dialog.getByLabel('Buyer name').fill('Walk-in Buyer');
  const sell = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  expect((await sell).status()).toBe(200);
  await expect(dialog).toBeHidden();

  const sold = await staffApi.getVehicle(v.id);
  expect(sold.status).toBe('SOLD');
  expect(sold.linkedCustomer ?? null).toBeNull();
  expect((sold as typeof sold & { soldToName: string | null }).soldToName).toBe('Walk-in Buyer');

  // CR-C1: the list repeats the buyer and the salesperson on the sold row.
  await expect(row).toContainText('Walk-in Buyer', LOAD);
});

test('CR-C2 / UI-23: the sell dialog shows the cost, the work-order spend and the list price', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle({ purchaseCost: 14200, repairCost: 0, listPrice: 21995 });
  // A completed work order adds its cost to the vehicle's work-order spend (WO-04).
  const created = await staffApi.post(`/api/v1/vehicles/${v.id}/work-orders`, { task: 'Detail and polish' });
  await expectStatus(created, 201);
  const wo = (await created.json()) as { id: number; task: string; version: number };
  await expectStatus(await staffApi.patch(`/api/v1/work-orders/${wo.id}`, {
    status: 'DONE', task: wo.task, assigneeUsername: null, dueOn: null, cost: 450.25,
    completionNote: 'Polished', version: wo.version,
  }), 200);

  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await expect(dialog).toBeVisible();
  await expect(field(dialog, 'Cost')).toContainText('$14,200.00');
  await expect(field(dialog, 'Work-order spend')).toContainText('$450.25');
  await expect(field(dialog, 'List price')).toContainText('$21,995.00');
});

test('CR-C2 / UI-23: the sell dialog shows "Not set" when the vehicle has no list price', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle({ purchaseCost: 9000, repairCost: null, listPrice: null });
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await expect(field(dialog, 'List price')).toContainText('Not set');
  await expect(field(dialog, 'Work-order spend')).toContainText('$0.00');
});

test('DMS-32 / TAX-05: the tax rate is picked from the offered rates, never typed', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle();
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  const rate = dialog.getByRole('combobox', { name: 'Tax rate' });
  // It starts on the dealership's rate and offers each province's rate; there is no box to type in.
  await expect(rate).toHaveValue('0.13', LOAD);
  await expect(rate.locator('option')).toHaveText([
    'Tax exempt 0%', 'AB, NT, NU, YT — GST 5%', 'SK — GST + PST 11%', 'BC, MB — GST + PST 12%',
    'ON — HST 13%', 'NS — HST 14%', 'QC — GST + QST 14.975%', 'NB, NL, PE — HST 15%',
  ]);
  await expect(dialog.getByRole('textbox', { name: /rate/i })).toHaveCount(0);

  await fillSale(dialog, SOLD_ON, '20000');
  await rate.selectOption({ label: 'QC — GST + QST 14.975%' });
  // GST and QST preview apart: 20,000 × 5% = 1,000.00 and 20,000 × 9.975% = 1,995.00.
  await expect(field(dialog, 'GST (5%)')).toBeVisible();
  await expect(dialog.getByLabel('GST amount')).toHaveText('$1,000.00');
  await expect(dialog.getByLabel('QST amount')).toHaveText('$1,995.00');
  await expect(dialog.getByLabel('HST amount')).toHaveCount(0);
  await expect(dialog.getByLabel('Total cost for customer')).toHaveText('$22,995.00');

  await chooseOtherBuyer(dialog);
  const sold = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  const res = await sold;
  expect(res.request().postDataJSON()).toMatchObject({ hstRate: 0.14975 });
  const body = await res.json();
  expect(body).toMatchObject({ soldHstRate: 0.14975, soldHst: 2995, soldTotal: 22995 });

  // The drawer keeps the two taxes apart too.
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(field(drawer, 'GST (5%)')).toContainText('$1,000.00', LOAD);
  await expect(field(drawer, 'QST (9.975%)')).toContainText('$1,995.00');
});

test('DMS-30 / INVOICE-10: the sell pop-up previews HST and the total on price + fees − discount', async ({
  staffPage: page, staffApi,
}) => {
  // Profit = 20,000 + 499.99 − 500 − 14,200 − 800 = 4,999.99.
  const v = await staffApi.createVehicle({ purchaseCost: 14200, repairCost: 800 });
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Sell', exact: true }).click();
  const dialog = sellDialog(page, v);
  await fillSale(dialog, SOLD_ON, '20000');
  await expect(dialog.getByLabel('HST amount')).toHaveText('$2,600.00', LOAD);
  await addFee(dialog, 'Office fee', '499.99');
  await dialog.getByLabel('Discount').fill('500');
  // 19,999.99 × 13% = 2,599.9987 → 2,600.00; total 22,599.99.
  await expect(dialog.getByLabel('HST amount')).toHaveText('$2,600.00');
  await expect(dialog.getByLabel('Total cost for customer')).toHaveText('$22,599.99');

  // A discount above price + fees is refused before the request.
  await dialog.getByLabel('Discount').fill('20500');
  await expect(dialog.getByLabel('Total cost for customer')).toHaveCount(0);
  await chooseOtherBuyer(dialog);
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  await expect(dialog.getByText('Discount cannot be more than the sold price plus the fees')).toBeVisible();

  await dialog.getByLabel('Discount').fill('500');
  const sold = page.waitForResponse((r) => isSellRequest(r.url(), r.request().method(), v.id));
  await dialog.getByRole('button', { name: 'Confirm sale' }).click();
  expect(await (await sold).json()).toMatchObject({
    soldPrice: 20000, soldFeeTotal: 499.99, soldDiscount: 500, soldHst: 2600, soldTotal: 22599.99,
    soldTitleStatus: 'CLEAN',
  });

  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await expect(field(drawer, 'Fees')).toContainText('Office fee $499.99', LOAD);
  await expect(field(drawer, 'Discount')).toContainText('$500.00');
  await expect(field(drawer, 'Total paid by customer')).toContainText('$22,599.99');
  await expect(field(drawer, 'Profit (sale before HST − purchase cost − repair cost)')).toContainText('$4,999.99');
  await expect(drawer.getByRole('link', { name: 'Open printable invoice' })).toHaveAttribute('href', `/dms/${v.id}/invoice`);
});
