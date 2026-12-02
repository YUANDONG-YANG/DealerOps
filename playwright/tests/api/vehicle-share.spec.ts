import type { APIRequestContext, APIResponse } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
  Api, aiAvailable, apiLogin, authHeaders, bindOwner, createDealership, expectError, expectStatus, publishAd,
  uniqueSuffix, type Vehicle,
} from '../../support/api';
import { env } from '../../support/env';

// Vehicle social share (SHOP-06 to SHOP-10): a dealer user reads the share payload of a vehicle
// listed on the buyer site, records the channel it was shared to, and crawlers read the public
// share page's Open Graph tags. Only a listed vehicle (in stock, ad READY, passed check) is shared.

test.describe.configure({ timeout: 120_000 });

type Share = {
  vehicleId: number; dealerId: number; title: string; caption: string; pageUrl: string; shareUrl: string;
  photoUrl: string | null;
};
type AuditEntry = { action: string; actorUsername: string; fieldSummary: Record<string, unknown> | null };

const NOT_LISTED = 'Only a vehicle listed on the buyer site can be shared. Mark its ad Ready with a passed check first.';
const CHANNEL_REQUIRED = 'Choose a share channel.';
const CHANNELS = ['FACEBOOK', 'INSTAGRAM', 'COPY_LINK', 'DOWNLOAD_PHOTO'] as const;
// A valid 1x1 PNG; the photo's pixels do not matter here, only that the vehicle has one.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function sharePath(vehicleId: number) {
  return `/api/v1/vehicles/${vehicleId}/share`;
}

function publicSharePath(dealerId: number, vehicleId: number) {
  return `/api/v1/public/dealers/${dealerId}/vehicles/${vehicleId}/share`;
}

async function readShare(api: Api, vehicleId: number) {
  const res = await api.get(sharePath(vehicleId));
  await expectStatus(res, 200);
  return (await res.json()) as Share;
}

async function expectNotListed(res: APIResponse) {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text}`).toBe(409);
  expect(JSON.parse(text)).toMatchObject({ code: 'NOT_PASSED', message: NOT_LISTED });
}

async function expectChannelError(res: APIResponse) {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text}`).toBe(400);
  const body = JSON.parse(text);
  expect(body.code, text).toBe('VALIDATION');
  expect(body.fieldErrors?.channel, text).toBe(CHANNEL_REQUIRED);
}

async function dealerIdOf(api: Api) {
  const res = await api.get('/api/v1/me');
  await expectStatus(res, 200);
  return ((await res.json()) as { dealerId: number }).dealerId;
}

/** The dealership's buyer-site slug from the public dealer directory. */
async function slugOf(api: Api, dealerId: number) {
  const res = await api.get('/api/v1/catalog/dealers');
  await expectStatus(res, 200);
  const found = ((await res.json()) as { id: number; slug: string }[]).find((d) => d.id === dealerId);
  expect(found, `dealer ${dealerId} in the public directory`).toBeTruthy();
  return found!.slug;
}

async function shareAudit(api: Api, vehicleId: number) {
  const res = await api.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: vehicleId, size: 50 });
  await expectStatus(res, 200);
  return ((await res.json()).items as AuditEntry[]).filter((e) => e.action === 'SHARE');
}

async function listVehicle(api: Api, v: Vehicle) {
  test.skip((await publishAd(api, v)) === 502, 'AI provider unavailable during check');
}

async function uploadPhoto(request: APIRequestContext, api: Api, vehicleId: number) {
  const res = await request.post(`${env.gatewayUrl}/api/v1/vehicles/${vehicleId}/photos`, {
    headers: authHeaders(api.token),
    multipart: { file: { name: 'photo.png', mimeType: 'image/png', buffer: PNG } },
  });
  await expectStatus(res, 201);
}

/**
 * Same origin and exact path. The server's configured gateway origin names `localhost` while the
 * specs may reach the gateway on `127.0.0.1`, so loopback host names are treated as one host.
 */
function expectUrl(actual: string, base: string, path: string) {
  const loopback = (host: string) => (['localhost', '127.0.0.1', '[::1]'].includes(host) ? 'loopback' : host);
  const a = new URL(actual);
  const b = new URL(base);
  expect(`${a.protocol}//${loopback(a.hostname)}:${a.port}`, actual)
    .toBe(`${b.protocol}//${loopback(b.hostname)}:${b.port}`);
  expect(a.pathname, actual).toBe(path);
  expect(a.search, actual).toBe('');
}

/** The same server path through the gateway origin the specs use. */
function viaGateway(url: string) {
  return `${env.gatewayUrl}${new URL(url).pathname}`;
}

function decodeHtml(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attrsOf(tag: string) {
  const attrs: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*"([^"]*)"/g)) attrs[m[1].toLowerCase()] = decodeHtml(m[2]);
  return attrs;
}

/** The decoded content of a `<meta property|name="key">` tag, or undefined when absent. */
function metaContent(html: string, key: string) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attrsOf(m[0]);
    if (attrs.property === key || attrs.name === key) return attrs.content;
  }
  return undefined;
}

function canonicalHref(html: string) {
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attrsOf(m[0]);
    if (attrs.rel === 'canonical') return attrs.href;
  }
  return undefined;
}

/** Anonymous GET of the public share page: the bare request context sends no Authorization header. */
function sharePage(request: APIRequestContext, dealerId: number, vehicleId: number) {
  return request.get(`${env.gatewayUrl}${publicSharePath(dealerId, vehicleId)}`);
}

/** A vehicle whose share payload must never carry these internal values (SHOP-02 rule). */
function vehicleWithSecrets(api: Api) {
  return api.createVehicle({ purchaseCost: 13579 });
}

function expectNoSecrets(text: string, v: Vehicle) {
  expect(text).not.toContain(v.vin);
  expect(text).not.toContain('13579');
  expect(text).not.toContain('13,579');
  // The ad body states the price; the share output does not.
  expect(text).not.toContain('16,995');
  expect(text).not.toContain('16995');
}

test('SHOP-08: a vehicle without a ready ad cannot be shared', async ({ staffApi }) => {
  const noAd = await staffApi.createVehicle();
  await expectNotListed(await staffApi.get(sharePath(noAd.id)));

  const draft = await staffApi.createVehicle();
  await staffApi.saveListing(draft.id, { title: 'Draft only', body: 'Draft only', adKind: 'CASH', medium: 'ONLINE' });
  await expectNotListed(await staffApi.get(sharePath(draft.id)));

  // A sold vehicle is not listed either.
  const sold = await staffApi.sellVehicle(await staffApi.createVehicle());
  await expectNotListed(await staffApi.get(sharePath(sold.id)));

  // The vehicle response tells the DMS to hide Share for each of them.
  for (const id of [noAd.id, draft.id, sold.id]) {
    const res = await staffApi.get(`/api/v1/vehicles/${id}`);
    await expectStatus(res, 200);
    expect((await res.json()).listedOnBuyerSite).toBe(false);
  }
});

test('SHOP-08: an unknown vehicle and another dealership\'s vehicle are not found', async ({ staffApi, rivalApi }) => {
  await expectError(await staffApi.get(sharePath(999_999_999)), 404, 'NOT_FOUND');
  await expectError(await staffApi.post(sharePath(999_999_999), { channel: 'FACEBOOK' }), 404, 'NOT_FOUND');

  const v = await staffApi.createVehicle();
  await expectError(await rivalApi.get(sharePath(v.id)), 404, 'NOT_FOUND');
  // Visibility is decided before the channel, so even a bad channel answers 404 here.
  await expectError(await rivalApi.post(sharePath(v.id), { channel: 'FACEBOOK' }), 404, 'NOT_FOUND');
  await expectError(await rivalApi.post(sharePath(v.id), { channel: 'NOPE' }), 404, 'NOT_FOUND');
  expect(await shareAudit(staffApi, v.id)).toEqual([]);
});

test('SHOP-08 / SHOP-10: the platform admin and an unbound user are refused', async ({ request, adminApi, staffApi }) => {
  const v = await staffApi.createVehicle();

  const adminGet = await adminApi.get(sharePath(v.id));
  expect(adminGet.status(), await adminGet.text()).toBe(403);
  const adminPost = await adminApi.post(sharePath(v.id), { channel: 'FACEBOOK' });
  expect(adminPost.status(), await adminPost.text()).toBe(403);

  // A login whose join request is still pending belongs to no dealership.
  const dealer = await createDealership(adminApi, 'E2E Share Dealer');
  await bindOwner(request, adminApi, dealer.id, 'e2e.share.owner');
  const id = uniqueSuffix();
  const account = { username: `e2e.share.unbound.${id}`, displayName: `E2E Share Unbound ${id}`,
    email: `e2e.share.unbound.${id}@example.com`, password: 'e2e-unbound-pass-1' };
  await expectStatus(await adminApi.post(`/api/v1/admin/dealers/${dealer.id}/members`, account), 202);
  const unbound = new Api(request, (await apiLogin(request, account.username, account.password)).accessToken);

  await expectError(await unbound.get(sharePath(v.id)), 403, 'FORBIDDEN');
  await expectError(await unbound.post(sharePath(v.id), { channel: 'FACEBOOK' }), 403, 'FORBIDDEN');
  expect(await shareAudit(staffApi, v.id)).toEqual([]);
});

test('SHOP-10: the channel is validated, and a vehicle that is not listed is not shared or audited', async ({ staffApi }) => {
  const v = await staffApi.createVehicle();

  for (const body of [{}, { channel: '' }, { channel: 'facebook' }, { channel: 'TWITTER' }, { channel: null }])
    await expectChannelError(await staffApi.post(sharePath(v.id), body));

  for (const channel of CHANNELS) await expectNotListed(await staffApi.post(sharePath(v.id), { channel }));
  expect(await shareAudit(staffApi, v.id)).toEqual([]);
});

test('SHOP-07: the public share page is 404 for an unlisted vehicle, an unknown dealer and the wrong dealer', async ({
  request, staffApi, rivalApi,
}) => {
  const dealerId = await dealerIdOf(staffApi);
  const v = await staffApi.createVehicle();
  expect((await sharePage(request, dealerId, v.id)).status()).toBe(404);
  expect((await sharePage(request, dealerId, 999_999_999)).status()).toBe(404);
  expect((await sharePage(request, 999_999_999, v.id)).status()).toBe(404);
  expect((await sharePage(request, await dealerIdOf(rivalApi), v.id)).status()).toBe(404);
});

test.describe('with the real AI', () => {
  test('SHOP-08: a listed vehicle returns the share payload with public values only; selling it ends sharing', async ({
    request, staffApi, staff2Api,
  }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const dealerId = await dealerIdOf(staffApi);
    const slug = await slugOf(staffApi, dealerId);
    const v = await vehicleWithSecrets(staffApi);
    await listVehicle(staffApi, v);
    const listing = await staffApi.getListing(v.id);
    expect((await (await staffApi.get(`/api/v1/vehicles/${v.id}`)).json()).listedOnBuyerSite).toBe(true);

    const res = await staffApi.get(sharePath(v.id));
    await expectStatus(res, 200);
    const raw = await res.text();
    const share = JSON.parse(raw) as Share;
    expect(Object.keys(share).sort()).toEqual(
      ['caption', 'dealerId', 'pageUrl', 'photoUrl', 'shareUrl', 'title', 'vehicleId']);

    const title = `${v.modelYear} ${v.make} ${v.model}`;
    expect(share).toMatchObject({ vehicleId: v.id, dealerId, title, photoUrl: null });
    expect(share.pageUrl.startsWith(`${env.webUrl}/`), share.pageUrl).toBe(true);
    expectUrl(share.pageUrl, env.webUrl, `/shop/${slug}/vehicles/${v.id}`);
    expectUrl(share.shareUrl, env.gatewayUrl, publicSharePath(dealerId, v.id));
    expect(share.caption).toBe(`${listing.title}\n${title} at ${env.dealerA.legalName}\n${share.pageUrl}`);
    expectNoSecrets(raw, v);

    // Every dealership tier may share; a sales member reads the same payload.
    expect(await readShare(staff2Api, v.id)).toEqual(share);

    await staffApi.sellVehicle(await staffApi.getVehicle(v.id));
    await expectNotListed(await staffApi.get(sharePath(v.id)));
    await expectNotListed(await staffApi.post(sharePath(v.id), { channel: 'FACEBOOK' }));
    expect((await sharePage(request, dealerId, v.id)).status()).toBe(404);
    expect(await shareAudit(staffApi, v.id)).toEqual([]);
  });

  test('SHOP-08: a listed vehicle of a dealership that becomes inactive is no longer listed or shared', async ({
    request, adminApi,
  }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const dealer = await createDealership(adminApi, 'E2E Share Inactive');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.share.inactive');
    const current = await (await adminApi.get(`/api/v1/admin/dealers/${dealer.id}`)).json();
    const v = await owner.api.createVehicle();
    test.skip((await publishAd(owner.api, v, current)) === 502, 'AI provider unavailable during check');
    expect((await (await owner.api.get(`/api/v1/vehicles/${v.id}`)).json()).listedOnBuyerSite).toBe(true);

    await expectStatus(await adminApi.patch(`/api/v1/admin/dealers/${dealer.id}`, {
      version: current.version, legalName: current.legalName, contactPhone: current.contactPhone,
      contactEmail: current.contactEmail, contactAddress: current.contactAddress, active: false,
    }), 200);

    // The DMS flag and the share API agree: no Share button, and sharing is refused.
    expect((await (await owner.api.get(`/api/v1/vehicles/${v.id}`)).json()).listedOnBuyerSite).toBe(false);
    await expectNotListed(await owner.api.get(sharePath(v.id)));
    await expectNotListed(await owner.api.post(sharePath(v.id), { channel: 'FACEBOOK' }));
    expect((await sharePage(request, dealer.id, v.id)).status()).toBe(404);
    expect(await shareAudit(owner.api, v.id)).toEqual([]);
  });

  test('SHOP-08 / SHOP-07: with a photo the payload and the share page carry the public photo URL', async ({
    request, staffApi,
  }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const dealerId = await dealerIdOf(staffApi);
    const v = await staffApi.createVehicle();
    await listVehicle(staffApi, v);
    expect((await readShare(staffApi, v.id)).photoUrl).toBeNull();

    await uploadPhoto(request, staffApi, v.id);
    const share = await readShare(staffApi, v.id);
    expect(share.photoUrl).not.toBeNull();
    expectUrl(share.photoUrl!, env.gatewayUrl, `/api/v1/public/dealers/${dealerId}/vehicles/${v.id}/photo`);

    // The photo URL is public: a crawler fetches it without a token.
    const photo = await request.get(viaGateway(share.photoUrl!));
    expect(photo.status()).toBe(200);
    expect(photo.headers()['content-type']).toMatch(/^image\//);

    const page = await sharePage(request, dealerId, v.id);
    expect(page.status(), await page.text()).toBe(200);
    expect(metaContent(await page.text(), 'og:image')).toBe(share.photoUrl);
  });

  test('SHOP-10: each channel is recorded as one VEHICLE SHARE audit row', async ({ request, staffApi }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const v = await staffApi.createVehicle();
    await listVehicle(staffApi, v);

    // An invalid channel on a listed vehicle is still a validation error and writes nothing.
    await expectChannelError(await staffApi.post(sharePath(v.id), { channel: 'instagram' }));
    await expectChannelError(await staffApi.post(sharePath(v.id), {}));
    expect(await shareAudit(staffApi, v.id)).toEqual([]);

    for (const channel of CHANNELS) {
      const res = await staffApi.post(sharePath(v.id), { channel });
      await expectStatus(res, 204);
      expect(await res.text()).toBe('');
    }

    const rows = await shareAudit(staffApi, v.id);
    expect(rows).toHaveLength(CHANNELS.length);
    expect(rows.map((r) => r.fieldSummary?.channel).sort()).toEqual([...CHANNELS].sort());
    for (const row of rows) {
      expect(row.actorUsername).toBe(env.staff.username);
      expect(Object.keys(row.fieldSummary ?? {})).toEqual(['channel']);
    }
  });

  test('SHOP-07: an anonymous crawler reads the share page\'s Open Graph tags and is sent to the vehicle page', async ({
    request, staffApi,
  }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const dealerId = await dealerIdOf(staffApi);
    const v = await vehicleWithSecrets(staffApi);
    await listVehicle(staffApi, v);
    const listing = await staffApi.getListing(v.id);
    const share = await readShare(staffApi, v.id);

    // The share URL the payload hands out is the page itself.
    const res = await request.get(viaGateway(share.shareUrl));
    const html = await res.text();
    expect(res.status(), html).toBe(200);
    expect(res.headers()['content-type']).toMatch(/^text\/html;\s*charset=utf-8$/i);
    expect(res.headers()['cache-control']).toMatch(/public/);
    expect(res.headers()['cache-control']).toMatch(/max-age=300/);

    const heading = `${share.title} – ${env.dealerA.legalName}`;
    expect(decodeHtml(/<title>([^<]*)<\/title>/i.exec(html)?.[1] ?? '')).toBe(heading);
    expect(metaContent(html, 'og:title')).toBe(heading);
    expect(metaContent(html, 'og:description')).toBe(listing.title);
    expect(metaContent(html, 'og:type')).toBe('website');
    expect(metaContent(html, 'og:url')).toBe(share.shareUrl);
    expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
    // No photo, no og:image tag.
    expect(metaContent(html, 'og:image')).toBeUndefined();
    expect(canonicalHref(html)).toBe(share.pageUrl);

    // Browsers move on to the SPA page; a visible link covers browsers without script.
    const links = [...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/gi)]
      .map((m) => ({ href: attrsOf(m[1]).href, text: decodeHtml(m[2]).trim() }));
    expect(links).toContainEqual({ href: share.pageUrl, text: 'View this vehicle' });
    expect(html).toContain('location.replace(');
    expectNoSecrets(html, v);

    // The same page through the explicit public path also answers without a token.
    expect((await sharePage(request, dealerId, v.id)).status()).toBe(200);
  });

  test('SHOP-07: listing text is HTML-encoded on the share page', async ({ request, staffApi }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const dealerId = await dealerIdOf(staffApi);
    const v = await staffApi.createVehicle();
    const dealer = env.dealerA;
    const crafted = `Used ${v.modelYear} ${v.make} ${v.model} "As-Is" & <Cash Deal>`;
    const listing = await staffApi.saveListing(v.id, {
      title: crafted,
      body: `Used ${v.modelYear} ${v.make} ${v.model}, sold as-is. Price $16,995 plus HST and licensing. `
        + 'Not used as a taxi, police vehicle, or daily rental. No extended warranty offered. '
        + `${dealer.legalName}, ${dealer.contactPhone}, ${dealer.contactEmail}, ${dealer.contactAddress}.`,
      adKind: 'CASH',
      medium: 'ONLINE',
    });
    expect(listing.title).toBe(crafted);
    const { httpStatus, check } = await staffApi.runCheck(listing);
    test.skip(httpStatus === 502, 'AI provider unavailable during check');
    test.skip(check.checkStatus !== 'PASSED', `the check did not pass the crafted title: ${JSON.stringify(check)}`);
    const fresh = await staffApi.getListing(v.id);
    await expectStatus(await staffApi.post(`/api/v1/listings/${fresh.id}/ready`, { version: fresh.version }), 200);

    const share = await readShare(staffApi, v.id);
    expect(share.caption.split('\n')[0]).toBe(crafted);

    const res = await sharePage(request, dealerId, v.id);
    const html = await res.text();
    expect(res.status(), html).toBe(200);
    // The raw markup never carries the listing's quote or angle brackets unencoded.
    expect(html).not.toContain('<Cash Deal>');
    expect(html).not.toContain('"As-Is"');
    expect(metaContent(html, 'og:description')).toBe(crafted);
  });
});
