import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { aiAvailable, expectStatus, publishAd, uniqueSuffix, type Api } from '../../support/api';
import { env } from '../../support/env';

// Buyer-site vehicle search across dealerships (design/21 SHOP-11). The default `page` fixture is
// signed out; the listed vehicle is prepared through the API.

test.describe.configure({ timeout: 120_000 });
const LOAD = { timeout: 30_000 };

/** The dealership's buyer-site URL name, read from its public inventory. */
async function slugOf(api: Api, request: APIRequestContext) {
  const me = await api.get('/api/v1/me');
  await expectStatus(me, 200);
  const { dealerId } = (await me.json()) as { dealerId: number };
  const res = await request.get(`${env.gatewayUrl}/api/v1/public/dealers/${dealerId}/inventory`);
  await expectStatus(res, 200);
  return ((await res.json()) as { slug: string }).slug;
}

test('SHOP-11 / SRC-04: the vehicle search sits above the dealership list, shows an empty state and clears back to the list', async ({ page }) => {
  await page.goto('/shop');
  const search = page.getByLabel('Search vehicles');
  await expect(search).toHaveAttribute('placeholder', /Toyota Corolla/);
  const dealerCard = page.getByRole('link').filter({ hasText: env.dealerA.legalName }).first();
  await expect(dealerCard).toBeVisible(LOAD);
  const searchBox = (await search.boundingBox())!;
  expect(searchBox.y).toBeLessThan((await page.getByLabel('Search dealerships').boundingBox())!.y);

  await search.fill(`no-such-model-${uniqueSuffix()}`);
  await search.press('Enter');
  await expect(page.getByText('No vehicles match your search.')).toBeVisible(LOAD);
  await expect(dealerCard).toHaveCount(0);
  await expect(page.getByLabel('Search dealerships')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(dealerCard).toBeVisible(LOAD);
});

test.describe('with the real AI', () => {
  // Tagged @serial like COMM-12: listing the vehicle needs a real AI ad check, which the parallel run's rate limit can skip.
  test('SHOP-11 / SRC-05: a search shows the matching cars with the dealership that has each one', { tag: '@serial' }, async ({
    page, request, staffApi,
  }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const model = `Corolla${uniqueSuffix()}`;
    const v = await staffApi.createVehicle({ make: 'Toyota', model, modelYear: 2021 });
    test.skip((await publishAd(staffApi, v)) === 502, 'AI provider unavailable during check');
    const slug = await slugOf(staffApi, request);

    await page.goto('/shop');
    await page.getByLabel('Search vehicles').fill(`toyota ${model.toLowerCase()}`);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const card = page.getByRole('article', { name: `2021 Toyota ${model}` });
    await expect(card).toHaveCount(1, LOAD);
    await expect(card.getByRole('link', { name: 'View details' })).toHaveAttribute('href', `/shop/${slug}/vehicles/${v.id}`);
    // Asking is done on the vehicle page, where the dealership is known.
    await expect(card.getByRole('button', { name: 'Ask about this vehicle' })).toHaveCount(0);

    await card.getByRole('link', { name: env.dealerA.legalName, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/shop/${slug}$`));
    await expect(page.getByRole('heading', { name: env.dealerA.legalName, level: 1 })).toBeVisible(LOAD);
  });
});
