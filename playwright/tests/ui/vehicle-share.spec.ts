import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
  aiAvailable, authHeaders, expectStatus, publishAd, uniqueSuffix, type Api, type Vehicle,
} from '../../support/api';
import { env } from '../../support/env';

// Sharing a listed vehicle from the DMS (SHOP-08 to SHOP-10) and the public vehicle page a shared
// link opens (SHOP-06). Listing a vehicle needs a passed ad check, so the cases that need a listed
// vehicle run with the real AI and skip when it is unavailable.

test.describe.configure({ timeout: 120_000 });
const LOAD = { timeout: 30_000 };

const INSTAGRAM_WITH_PHOTO = 'Caption copied and photo downloaded. Open Instagram and create a post with them.';
const INSTAGRAM_NO_PHOTO = 'Caption copied. Open Instagram and create a post with it.';
const FACEBOOK_SHARER = 'https://www.facebook.com/sharer/sharer.php?u=';
const NOT_LISTED = 'Only a vehicle listed on the buyer site can be shared. Mark its ad Ready with a passed check first.';

// A 1x1 PNG, enough for the photo endpoints.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

type ShareInfo = {
  vehicleId: number; dealerId: number; title: string; caption: string; pageUrl: string; shareUrl: string;
  photoUrl: string | null;
};

type AuditItem = { action: string; entityType: string; entityId: number; fieldSummary: Record<string, unknown> | null };

async function dealerIdOf(api: Api) {
  const res = await api.get('/api/v1/me');
  await expectStatus(res, 200);
  return ((await res.json()) as { dealerId: number }).dealerId;
}

/** A vehicle with a unique model name, listed on the buyer site; optionally with one photo. */
async function listedVehicle(request: APIRequestContext, api: Api, withPhoto = false) {
  test.skip(!(await aiAvailable(request)), 'AI service is not UP');
  const v = await api.createVehicle({ model: `Share${uniqueSuffix()}` });
  if (withPhoto) {
    const res = await request.post(`${env.gatewayUrl}/api/v1/vehicles/${v.id}/photos`, {
      headers: authHeaders(api.token),
      multipart: { file: { name: 'photo.png', mimeType: 'image/png', buffer: PNG } },
    });
    await expectStatus(res, 201);
  }
  test.skip((await publishAd(api, v)) === 502, 'AI provider unavailable during check');
  return v;
}

async function shareInfo(api: Api, id: number) {
  const res = await api.get(`/api/v1/vehicles/${id}/share`);
  await expectStatus(res, 200);
  return (await res.json()) as ShareInfo;
}

async function shareChannels(api: Api, id: number) {
  const res = await api.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: id, size: 50 });
  await expectStatus(res, 200);
  return ((await res.json()).items as AuditItem[])
    .filter((a) => a.action === 'SHARE')
    .map((a) => a.fieldSummary?.channel);
}

/**
 * Records clipboard writes in `window.__copied` and, by default, hides the Web Share API so the
 * desktop fallback runs.
 */
async function stubBrowserApis(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { w.__copied.push(text); } },
    });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });
}

function copied(page: Page) {
  return page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
}

async function openDmsRow(page: Page, vin: string): Promise<Locator> {
  await page.goto('/dms');
  await page.getByPlaceholder('Search VIN, stock #, make or model').fill(vin);
  const row = page.getByRole('row').filter({ has: page.getByRole('cell', { name: vin, exact: true }) });
  await expect(row).toHaveCount(1, LOAD);
  return row;
}

async function openShareDialog(page: Page, v: Vehicle) {
  const row = await openDmsRow(page, v.vin);
  await row.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Share vehicle' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Answers Facebook locally so the sharer popup never reaches the real site. */
async function fakeFacebook(context: BrowserContext) {
  await context.route('https://www.facebook.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Facebook sharer</body></html>' }));
}

test('SHOP-08: a sold vehicle row has no Share action', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle({ model: `Sold${uniqueSuffix()}` });
  await staffApi.sellVehicle(v);
  const row = await openDmsRow(page, v.vin);
  await expect(row.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
});

test('SHOP-08: an in-stock vehicle that is not listed has no Share action', async ({ staffPage: page, staffApi }) => {
  const v = await staffApi.createVehicle({ model: `Draft${uniqueSuffix()}` });
  const row = await openDmsRow(page, v.vin);
  await expect(row.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  expect(await shareChannels(staffApi, v.id)).toEqual([]);
});

test('SHOP-06: an unlisted vehicle id on the public page says it is no longer listed', async ({ page, staffApi }) => {
  const dealerId = await dealerIdOf(staffApi);
  const v = await staffApi.createVehicle({ model: `Gone${uniqueSuffix()}` });
  await page.goto(`/shop/${dealerId}/vehicles/${v.id}`);
  await expect(page.getByText('This vehicle is no longer listed.')).toBeVisible(LOAD);
  await expect(page.getByRole('heading', { name: `${v.modelYear} ${v.make} ${v.model}` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ask about this vehicle' })).toHaveCount(0);
  await page.getByRole('link', { name: `← All vehicles from ${env.dealerA.legalName}` }).click();
  await expect(page.getByRole('heading', { name: env.dealerA.legalName, level: 1 })).toBeVisible(LOAD);
});

test.describe('with the real AI', () => {
  test('SHOP-08: a listed vehicle opens the Share dialog with its caption and the four channels', async ({
    staffPage: page, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    expect(info.title).toBe(`${v.modelYear} ${v.make} ${v.model}`);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('heading', { name: `Share ${info.title}` })).toBeVisible(LOAD);
    const caption = dialog.getByLabel('Share caption');
    await expect(caption).toHaveValue(info.caption);
    await expect(caption).not.toBeEditable();
    await expect(dialog.getByRole('link', { name: info.pageUrl })).toBeVisible();
    for (const name of ['Share to Facebook', 'Share to Instagram', 'Copy link', 'Download photo', 'Close'])
      await expect(dialog.getByRole('button', { name })).toBeVisible();
    // SHOP-02 rule: nothing internal is shared.
    await expect(dialog).not.toContainText(v.vin);
  });

  test('SHOP-09 / SHOP-10: Copy link copies the vehicle page link and is audited', async ({
    staffPage: page, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    await stubBrowserApis(page);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('heading', { name: `Share ${info.title}` })).toBeVisible(LOAD);
    await dialog.getByRole('button', { name: 'Copy link' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Link copied.', LOAD);
    expect(await copied(page)).toEqual([info.pageUrl]);
    await expect.poll(() => shareChannels(staffApi, v.id), LOAD).toEqual(['COPY_LINK']);
  });

  test('SHOP-09 / SHOP-10: Share to Facebook opens the sharer with the share link and is audited', async ({
    staffPage: page, context, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    await fakeFacebook(context);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('heading', { name: `Share ${info.title}` })).toBeVisible(LOAD);
    const popupPromise = context.waitForEvent('page');
    await dialog.getByRole('button', { name: 'Share to Facebook' }).click();
    const popup = await popupPromise;
    await popup.waitForURL(/^https:\/\/www\.facebook\.com\/sharer\//, LOAD);
    expect(popup.url().startsWith(FACEBOOK_SHARER), popup.url()).toBe(true);
    expect(popup.url()).toContain(encodeURIComponent(info.shareUrl));
    await popup.close();
    await expect.poll(() => shareChannels(staffApi, v.id), LOAD).toEqual(['FACEBOOK']);
  });

  test('SHOP-09 / SHOP-08: Facebook closes its window when the vehicle stops being listed before the click', async ({
    staffPage: page, context, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    await fakeFacebook(context);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('heading', { name: `Share ${info.title}` })).toBeVisible(LOAD);
    await staffApi.sellVehicle(await staffApi.getVehicle(v.id));

    // The window opens during the click and is closed when the audit call is refused.
    const popupPromise = context.waitForEvent('page');
    await dialog.getByRole('button', { name: 'Share to Facebook' }).click();
    const popup = await popupPromise;
    await popup.waitForEvent('close', LOAD);
    await expect(dialog.getByText(NOT_LISTED)).toBeVisible(LOAD);
    expect(await shareChannels(staffApi, v.id)).toEqual([]);
  });

  test('SHOP-09 / SHOP-10: Share to Instagram on desktop copies the caption and downloads the photo', async ({
    staffPage: page, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi, true);
    const info = await shareInfo(staffApi, v.id);
    expect(info.photoUrl).toBeTruthy();
    await stubBrowserApis(page);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('img', { name: 'Vehicle photo' })).toBeVisible(LOAD);
    await expect(dialog.getByRole('button', { name: 'Download photo' })).toBeEnabled();
    const downloadPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Share to Instagram' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`vehicle-${v.id}.jpg`);
    await expect(dialog.getByRole('status')).toHaveText(INSTAGRAM_WITH_PHOTO, LOAD);
    expect(await copied(page)).toEqual([info.caption]);
    await expect.poll(() => shareChannels(staffApi, v.id), LOAD).toEqual(['INSTAGRAM']);

    // Download photo saves the same file on its own and is audited as its own channel.
    const secondPromise = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download photo' }).click();
    expect((await secondPromise).suggestedFilename()).toBe(`vehicle-${v.id}.jpg`);
    await expect(dialog.getByRole('status')).toHaveText('Photo downloaded.', LOAD);
    await expect.poll(async () => (await shareChannels(staffApi, v.id)).sort(), LOAD)
      .toEqual(['DOWNLOAD_PHOTO', 'INSTAGRAM']);
  });

  test('SHOP-09: without a photo, Download photo is disabled and Instagram only copies the caption', async ({
    staffPage: page, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    expect(info.photoUrl ?? null).toBeNull();
    await stubBrowserApis(page);

    const dialog = await openShareDialog(page, v);
    await expect(dialog.getByRole('heading', { name: `Share ${info.title}` })).toBeVisible(LOAD);
    await expect(dialog.getByRole('img', { name: 'Vehicle photo' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Download photo' })).toBeDisabled();

    let downloads = 0;
    page.on('download', () => { downloads++; });
    await dialog.getByRole('button', { name: 'Share to Instagram' }).click();
    await expect(dialog.getByRole('status')).toHaveText(INSTAGRAM_NO_PHOTO, LOAD);
    expect(await copied(page)).toEqual([info.caption]);
    expect(downloads).toBe(0);
    await expect.poll(() => shareChannels(staffApi, v.id), LOAD).toEqual(['INSTAGRAM']);
  });

  test('SHOP-06: the shared link opens a public vehicle page reachable from the dealership page', async ({
    page, request, staffApi,
  }) => {
    const v = await listedVehicle(request, staffApi);
    const info = await shareInfo(staffApi, v.id);
    const vehiclePath = new URL(info.pageUrl).pathname;
    const dealerPath = vehiclePath.replace(/\/vehicles\/\d+$/, '');
    expect(vehiclePath).toBe(`${dealerPath}/vehicles/${v.id}`);

    // The dealership page links each card to its vehicle page.
    await page.goto(dealerPath);
    await expect(page.getByRole('heading', { name: env.dealerA.legalName, level: 1 })).toBeVisible(LOAD);
    const card = page.getByRole('article', { name: info.title });
    await expect(card).toHaveCount(1, LOAD);
    await card.getByRole('link', { name: 'View details' }).click();
    await expect(page).toHaveURL(new RegExp(`${vehiclePath}$`));

    await expect(page.getByRole('heading', { name: info.title, level: 1 })).toBeVisible(LOAD);
    await expect(page.getByText(env.dealerA.contactPhone).first()).toBeVisible();
    await expect(page.locator('body')).not.toContainText(v.vin);
    await page.getByRole('button', { name: 'Ask about this vehicle' }).click();
    await expect(page.getByRole('dialog', { name: 'Ask about this vehicle' })).toBeVisible();

    // A direct visit to the shared page link renders the same page; the back link returns to the list.
    await page.goto(vehiclePath);
    await expect(page.getByRole('heading', { name: info.title, level: 1 })).toBeVisible(LOAD);
    await page.getByRole('link', { name: `← All vehicles from ${env.dealerA.legalName}` }).click();
    await expect(page).toHaveURL(new RegExp(`${dealerPath}$`));
    await expect(page.getByRole('heading', { name: env.dealerA.legalName, level: 1 })).toBeVisible(LOAD);
  });
});
