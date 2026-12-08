import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { uniqueSuffix } from '../../support/api';

// DMS-23 / INV-05: each inventory row shows the vehicle's first photo as a small thumbnail beside
// year, make and model, or a neutral placeholder without photos, in My inventory and in Other
// dealerships (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md).

// A make unique to one test, so searching for it shows only this test's rows.
function uniqueMake() {
  return `Thumb${uniqueSuffix()}`.slice(0, 30);
}

function searchBox(page: Page) {
  return page.getByPlaceholder('Search VIN, stock #, make or model');
}

function rowOf(page: Page, vin: string) {
  return page.locator('table.table tbody tr').filter({ hasText: vin });
}

/** The Year Make Model cell, found by its header so a column reorder cannot hide a regression. */
async function ymmCell(page: Page, vin: string) {
  const headers = await page.locator('table.table thead th').allTextContents();
  const index = headers.findIndex((h) => h.trim() === 'Year Make Model');
  expect(index, 'Year Make Model column').toBeGreaterThanOrEqual(0);
  return rowOf(page, vin).locator('td').nth(index);
}

async function expectThumbnail(page: Page, vin: string, ymm: string) {
  const cell = await ymmCell(page, vin);
  await expect(cell).toHaveText(ymm);
  const img = cell.getByRole('img', { name: ymm, exact: true });
  await expect(img).toBeVisible();
  // The blob loaded and decoded: a broken image has no natural width.
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(await img.getAttribute('src')).toMatch(/^blob:/);
  await expect(cell.getByRole('img', { name: 'No photo' })).toHaveCount(0);
}

async function expectPlaceholder(page: Page, vin: string, ymm: string) {
  const cell = await ymmCell(page, vin);
  await expect(cell).toHaveText(ymm);
  await expect(cell.getByRole('img', { name: 'No photo' })).toBeVisible();
  await expect(cell.locator('img')).toHaveCount(0);
}

test.describe('DMS-23 inventory row photo', () => {
  test('DMS-23 / INV-05: My inventory shows the cover photo beside year make model, a placeholder without photos', async ({
    staffPage: page, staffApi,
  }) => {
    const make = uniqueMake();
    const withPhoto = await staffApi.createVehicle({ make, model: 'Ram', modelYear: 2019 });
    const withoutPhoto = await staffApi.createVehicle({ make, model: 'Ram', modelYear: 2019 });
    await staffApi.uploadPhoto(withPhoto.id);
    const ymm = `2019 ${make} Ram`;

    await page.goto('/dms');
    await expect(page.getByRole('heading', { name: 'DMS' })).toBeVisible();
    await searchBox(page).fill(make);
    await expect(page.locator('table.table tbody tr')).toHaveCount(2);

    await expectThumbnail(page, withPhoto.vin, ymm);
    await expectPlaceholder(page, withoutPhoto.vin, ymm);
  });

  test('DMS-23 / INV-05: Other dealerships shows another dealership\'s cover photo and the placeholder', async ({
    staffPage: page, rivalApi,
  }) => {
    const make = uniqueMake();
    const withPhoto = await rivalApi.createVehicle({ make, model: 'Ram', modelYear: 2019 });
    const withoutPhoto = await rivalApi.createVehicle({ make, model: 'Ram', modelYear: 2019 });
    await rivalApi.uploadPhoto(withPhoto.id);
    const ymm = `2019 ${make} Ram`;

    await page.goto('/dms');
    await page.getByRole('button', { name: 'Other dealerships' }).click();
    await searchBox(page).fill(make);
    await expect(page.locator('table.table tbody tr')).toHaveCount(2);

    await expectThumbnail(page, withPhoto.vin, ymm);
    await expectPlaceholder(page, withoutPhoto.vin, ymm);
  });

  test('DMS-23 / INV-05: the thumbnail and the text start at the same place on every row', async ({
    staffPage: page, staffApi,
  }) => {
    const make = uniqueMake();
    // Model names of very different lengths: a centred cell would indent the shorter row.
    const short = await staffApi.createVehicle({ make, model: 'Q5', modelYear: 2019 });
    const long = await staffApi.createVehicle({ make, model: 'Transit Connect Cargo', modelYear: 2019 });
    await staffApi.uploadPhoto(short.id);

    await page.goto('/dms');
    await expect(page.getByRole('heading', { name: 'DMS' })).toBeVisible();
    await searchBox(page).fill(make);
    await expect(page.locator('table.table tbody tr')).toHaveCount(2);

    const shortCell = await ymmCell(page, short.vin);
    const longCell = await ymmCell(page, long.vin);
    const shortThumb = shortCell.locator('.vehicle-thumb');
    const longThumb = longCell.locator('.vehicle-thumb');
    await expect(shortThumb).toBeVisible();
    await expect(longThumb).toBeVisible();

    const a = await shortThumb.boundingBox();
    const b = await longThumb.boundingBox();
    expect(a, 'thumbnail box').toBeTruthy();
    expect(b, 'thumbnail box').toBeTruthy();
    // Same left edge and same size, so the text after the fixed thumbnail lines up as well.
    expect(Math.abs(a!.x - b!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(a!.height - b!.height)).toBeLessThanOrEqual(1);
  });
});
