import { test, expect } from '../../support/fixtures';
import { uniqueSuffix, type Vehicle } from '../../support/api';
import { env } from '../../support/env';
import type { Locator, Page } from '@playwright/test';

// DMS-22 / INV-04: the read-only View pop-up of a vehicle on /dms, with its details and a photo
// gallery (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md).
// Dealer A's owner (staffPage) views an own vehicle and one of dealer B (e2e.rival).

test.describe.configure({ timeout: 90_000 });

/** The `<dd>` of the pop-up field whose label is exactly `label`. */
function field(dialog: Locator, label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return dialog.locator('.vehicle-view-fields > div')
    .filter({ has: dialog.page().locator('dt', { hasText: new RegExp(`^${escaped}$`) }) })
    .locator('dd');
}

function fieldLabels(dialog: Locator) {
  return dialog.locator('.vehicle-view-fields dt').allInnerTexts();
}

function viewDialog(page: Page, v: Vehicle) {
  return page.getByRole('dialog', { name: `${v.modelYear} ${v.make} ${v.model}` });
}

/** The large photo shows a loaded image, not the placeholder. */
async function expectLoadedPhoto(dialog: Locator) {
  const photo = dialog.locator('img.vehicle-view-photo');
  await expect(photo).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  return photo;
}

async function openOwn(page: Page, v: Vehicle) {
  await page.goto('/dms');
  await page.getByPlaceholder('Search VIN, stock #, make or model').fill(v.vin);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: v.vin });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'View', exact: true }).click();
  const dialog = viewDialog(page, v);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openShared(page: Page, v: Vehicle) {
  await page.goto('/dms');
  await page.getByRole('button', { name: 'Other dealerships' }).click();
  const search = page.getByPlaceholder('Search VIN, stock #, make or model');
  await search.fill(v.vin);
  await search.press('Enter');
  const row = page.getByRole('row').filter({ hasText: v.vin });
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: 'View', exact: true }).click();
  const dialog = viewDialog(page, v);
  await expect(dialog).toBeVisible();
  return dialog;
}

test('DMS-22 / INV-04: View on an own vehicle shows every field and the photo gallery, and closes with Escape', async ({
  staffPage: page, staffApi,
}) => {
  const id = uniqueSuffix();
  const v = await staffApi.createVehicle({
    model: `View${id}`, purchaseCost: 14200, repairCost: 800, source: 'AUCTION',
    acquiredFromName: `Acquired ${id}`, acquiredFromAddress: '5 Auction Way, Calgary, AB',
    mileageKm: 30500, exteriorColor: 'Blue', stockNumber: `S${id}`.slice(0, 20), listPrice: 16995,
  });
  await staffApi.uploadPhoto(v.id);
  await staffApi.uploadPhoto(v.id);

  // Records every revoked object URL, so the test can see the gallery's photos released on close.
  await page.addInitScript(() => {
    const revoke = URL.revokeObjectURL.bind(URL);
    const revoked: string[] = [];
    (window as unknown as { revokedUrls: string[] }).revokedUrls = revoked;
    URL.revokeObjectURL = (url: string) => { revoked.push(url); revoke(url); };
  });
  const dialog = await openOwn(page, v);
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toBeFocused();

  await expect(field(dialog, 'VIN')).toHaveText(v.vin);
  await expect(field(dialog, 'Mileage')).toHaveText('30,500 km');
  await expect(field(dialog, 'Exterior colour')).toHaveText('Blue');
  await expect(field(dialog, 'List price')).toHaveText('$16,995.00');
  await expect(field(dialog, 'Status')).toHaveText('In stock');
  await expect(field(dialog, 'Source')).toHaveText('Auction');
  await expect(field(dialog, 'Acquired from')).toHaveText(`Acquired ${id}`);
  await expect(field(dialog, 'Acquired from address')).toHaveText('5 Auction Way, Calgary, AB');
  await expect(field(dialog, 'Purchase cost')).toHaveText('$14,200.00');
  await expect(field(dialog, 'Repair cost')).toHaveText('$800.00');
  await expect(field(dialog, 'Sold price')).toHaveText('Not set');
  // An own vehicle has no dealership card.
  expect(await fieldLabels(dialog)).not.toContain('Dealership');

  // Gallery: the first photo is large, the thumbnails switch it.
  const photo = await expectLoadedPhoto(dialog);
  const first = dialog.getByRole('button', { name: 'Show photo 1' });
  const second = dialog.getByRole('button', { name: 'Show photo 2' });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  const shownUrls = [await photo.getAttribute('src'), await first.locator('img').getAttribute('src')];
  expect(shownUrls[0]).toBe(await second.locator('img').getAttribute('src'));

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // Both photos' object URLs are revoked once the pop-up closes.
  const revoked = await page.evaluate(() => (window as unknown as { revokedUrls: string[] }).revokedUrls);
  expect(revoked).toEqual(expect.arrayContaining(shownUrls));
});

test('DMS-22 / INV-04: View on a vehicle without photos shows the placeholder and closes with Close', async ({
  staffPage: page, staffApi,
}) => {
  const v = await staffApi.createVehicle({ model: `View${uniqueSuffix()}` });
  const dialog = await openOwn(page, v);
  await expect(dialog.getByRole('img', { name: 'No photos' })).toBeVisible();
  await expect(dialog.locator('img.vehicle-view-photo')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('DMS-22 / INV-04: View on another dealership\'s vehicle shows the restricted fields, the dealership card and its photos', async ({
  staffPage: page, rivalApi,
}) => {
  const id = uniqueSuffix();
  const v = await rivalApi.createVehicle({
    model: `Rival${id}`, purchaseCost: 14321, repairCost: 7777.77, source: 'AUCTION',
    acquiredFromName: `Secret seller ${id}`, acquiredFromAddress: '9 Hidden Road, Calgary, AB',
    listPrice: 18500,
  });
  await rivalApi.uploadPhoto(v.id);

  const dialog = await openShared(page, v);
  await expect(field(dialog, 'Dealership')).toHaveText(env.dealerB.legalName);
  await expect(field(dialog, 'Dealership phone')).toHaveText(env.dealerB.contactPhone);
  await expect(field(dialog, 'Dealership email')).toHaveText(env.dealerB.contactEmail);
  await expect(field(dialog, 'Dealership address')).toHaveText(env.dealerB.contactAddress);
  await expect(field(dialog, 'VIN')).toHaveText(v.vin);
  await expect(field(dialog, 'List price')).toHaveText('$18,500.00');
  await expectLoadedPhoto(dialog);
  // A single photo needs no thumbnails.
  await expect(dialog.getByRole('button', { name: /^Show photo/ })).toHaveCount(0);

  // None of the cost, source, acquired-from or sale fields, by label or by value.
  const labels = await fieldLabels(dialog);
  for (const hidden of ['Source', 'Acquired from', 'Acquired from address', 'Purchase cost', 'Repair cost',
    'Sold price', 'Sold by', 'Sold to', 'Open work orders', 'Leads']) {
    expect(labels).not.toContain(hidden);
  }
  for (const secret of ['14,321', '7,777.77', `Secret seller ${id}`, '9 Hidden Road', 'Auction']) {
    await expect(dialog).not.toContainText(secret);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

// DMS-29: Print in the View pop-up prints a one-page vehicle sheet
// (requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md).

/** The printed value of the sheet row whose label is exactly `label`. */
function sheetValue(sheet: Locator, label: string) {
  return sheet.locator('tr')
    .filter({ has: sheet.page().locator('th', { hasText: new RegExp(`^${label}$`) }) })
    .locator('td');
}

/** Switches to print media and checks the sheet is the only thing shown, with its nine lines. */
async function expectPrintedSheet(page: Page, dialog: Locator, dealerName: string, values: Record<string, string>) {
  const sheet = page.locator('.vehicle-print-sheet');
  await expect(sheet).toHaveCount(1);
  await expect(sheet).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#root')).toBeHidden();
  await expect(sheet.locator('h1')).toHaveText(dealerName);
  expect(await sheet.locator('th').allInnerTexts())
    .toEqual(['VIN', 'Year', 'Make', 'Model', 'List price', 'Stock number', 'Mileage', 'Fuel type']);
  for (const [label, value] of Object.entries(values)) {
    await expect(sheetValue(sheet, label)).toHaveText(value);
  }
  await page.emulateMedia({ media: 'screen' });
  await expect(dialog).toBeVisible();
  return sheet;
}

test('DMS-29 / VIEW-PRINT-01: Print beside Close prints the own dealership and the vehicle\'s eight listing fields', async ({
  staffPage: page, staffApi,
}) => {
  const id = uniqueSuffix();
  const stockNumber = `P${id}`.slice(0, 20);
  const v = await staffApi.createVehicle({
    model: `Print${id}`, modelYear: 2021, mileageKm: 42100, stockNumber, listPrice: 21995.5, fuelType: 'PLUGIN_HYBRID',
    purchaseCost: 15432, acquiredFromName: `Seller ${id}`,
  });
  // Counts window.print() calls instead of opening the browser's print dialog.
  await page.addInitScript(() => {
    const w = window as unknown as { printCalls: number };
    w.printCalls = 0;
    window.print = () => { w.printCalls += 1; };
  });
  const dialog = await openOwn(page, v);
  await expect(dialog.locator('.dialog-footer').getByRole('button')).toHaveText(['Print', 'Close']);

  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printCalls: number }).printCalls)).toBe(1);

  const sheet = await expectPrintedSheet(page, dialog, env.dealerName, {
    VIN: v.vin, Year: '2021', Make: v.make, Model: v.model, 'List price': '$21,995.50',
    'Stock number': stockNumber, Mileage: '42,100 km', 'Fuel type': 'Plug-in hybrid',
  });
  // Nothing else from the pop-up is printed.
  for (const other of ['15,432', `Seller ${id}`, 'Auction', 'Status']) {
    await expect(sheet).not.toContainText(other);
  }

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(sheet).toHaveCount(0);
});

test('DMS-29 / VIEW-PRINT-02: missing listing fields print "Not recorded"', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle({ model: `Print${uniqueSuffix()}` });
  const dialog = await openOwn(page, v);
  await expectPrintedSheet(page, dialog, env.dealerName, {
    VIN: v.vin, Year: String(v.modelYear), 'List price': 'Not recorded', 'Stock number': 'Not recorded',
    Mileage: 'Not recorded', 'Fuel type': 'Not recorded',
  });
});

test('DMS-29 / VIEW-PRINT-03: printing another dealership\'s vehicle prints that dealership\'s name', async ({
  staffPage: page, rivalApi,
}) => {
  const v = await rivalApi.createVehicle({ model: `RivalPrint${uniqueSuffix()}`, listPrice: 18500, fuelType: 'DIESEL' });
  const dialog = await openShared(page, v);
  await expectPrintedSheet(page, dialog, env.dealerB.legalName, {
    VIN: v.vin, Make: v.make, Model: v.model, 'List price': '$18,500.00', 'Fuel type': 'Diesel',
  });
});
