import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
  Api, addMember, bindOwner, createDealership, expectError, expectStatus, meOf, type Vehicle,
} from '../../support/api';
import { env } from '../../support/env';

// DMS-21 (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md): an Owner
// or Manager reads the in-stock and sold, non-deleted vehicles of every other active dealership
// through GET /api/v1/vehicles/shared, read only and without the hidden cost, source and sale
// fields. Sales members and the platform admin are refused; the own-inventory endpoints still
// answer 404 for another dealership's vehicle. Dealer A is E2E Motors, dealer B is E2E Rival Autos.

const SHARED = '/api/v1/vehicles/shared';
const SHARED_DENIED = "Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.";

// §2 of the change request: none of these keys may appear on another dealership's vehicle.
const HIDDEN_KEYS = [
  'purchaseCost', 'repairCost', 'source', 'sourceOther', 'acquiredFromName', 'acquiredFromAddress',
  'soldPrice', 'soldToName', 'soldBy',
];

type SharedVehicle = {
  id: number; dealerId: number; dealerName: string; dealerContactPhone: string; vin: string;
  status: 'IN_STOCK' | 'SOLD'; listPrice: number | null; soldOn: string | null; coverPhotoId: number | null;
};
type SharedPage = { items: SharedVehicle[]; totalElements: number };

function managerApi(request: APIRequestContext) {
  return Api.as(request, env.manager.username, env.manager.password);
}

async function sharedList(api: Api, params: Record<string, string | number>) {
  const res = await api.get(SHARED, params);
  await expectStatus(res, 200);
  return (await res.json()) as SharedPage;
}

function expectNoHiddenKeys(item: Record<string, unknown>) {
  for (const key of HIDDEN_KEYS) expect(Object.keys(item), `hidden key ${key}`).not.toContain(key);
}

/** One in-stock and one sold vehicle of dealer B, with a sale price and a custom source set. */
async function rivalStock(rivalApi: Api) {
  const inStock = await rivalApi.createVehicle({
    source: 'OTHER', sourceOther: 'Lease return', acquiredFromName: 'Private Seller',
    acquiredFromAddress: '9 Hidden Lane, Calgary, AB', listPrice: 21500,
  });
  const sold = await rivalApi.sellVehicle(await rivalApi.createVehicle({ listPrice: 19900 }), 18750);
  return { inStock, sold };
}

test.describe('DMS-21 shared inventory API', () => {
  test('DMS-21 / INV-01: a manager sees the other dealership\'s in-stock and sold vehicles, never its own', async ({
    request, staffApi, rivalApi,
  }) => {
    const manager = await managerApi(request);
    const ownDealerId = (await meOf(staffApi)).dealerId!;
    const rivalDealerId = (await meOf(rivalApi)).dealerId!;
    const { inStock, sold } = await rivalStock(rivalApi);
    const own = await staffApi.createVehicle();

    for (const [vehicle, status] of [[inStock, 'IN_STOCK'], [sold, 'SOLD']] as [Vehicle, string][]) {
      const page = await sharedList(manager, { q: vehicle.vin });
      expect(page.totalElements).toBe(1);
      const row = page.items[0];
      expect(row).toMatchObject({
        id: vehicle.id, dealerId: rivalDealerId, dealerName: env.dealerB.legalName,
        dealerContactPhone: env.dealerB.contactPhone, vin: vehicle.vin, status,
      });
      expectNoHiddenKeys(row);
    }
    expect((await sharedList(manager, { q: sold.vin })).items[0].soldOn).toBe(sold.soldOn);

    // The caller's own dealership is never part of the shared view, even when asked for by id.
    expect((await sharedList(manager, { q: own.vin })).totalElements).toBe(0);
    expect((await sharedList(manager, { dealerId: ownDealerId })).totalElements).toBe(0);
    const anyPage = await sharedList(manager, { size: 100 });
    expect(anyPage.items.every((v) => v.dealerId !== ownDealerId)).toBe(true);
    await expectError(await manager.get(`${SHARED}/${own.id}`), 404, 'NOT_FOUND');

    // The detail of B's vehicle carries the same restricted fields and B's contact card.
    const detailRes = await manager.get(`${SHARED}/${inStock.id}`);
    await expectStatus(detailRes, 200);
    const detail = (await detailRes.json()) as Record<string, unknown>;
    expect(detail).toMatchObject({ id: inStock.id, dealerName: env.dealerB.legalName, listPrice: 21500 });
    expectNoHiddenKeys(detail);
  });

  test('DMS-21 / INV-01: the owner may read it too; the status and dealership filters narrow the list', async ({
    request, staffApi, rivalApi,
  }) => {
    const manager = await managerApi(request);
    const rivalDealerId = (await meOf(rivalApi)).dealerId!;
    const { inStock, sold } = await rivalStock(rivalApi);

    expect((await sharedList(staffApi, { q: inStock.vin })).items.map((v) => v.id)).toEqual([inStock.id]);

    expect((await sharedList(manager, { q: sold.vin, status: 'IN_STOCK' })).totalElements).toBe(0);
    expect((await sharedList(manager, { q: sold.vin, status: 'SOLD' })).items.map((v) => v.id)).toEqual([sold.id]);
    const soldOnly = await sharedList(manager, { status: 'SOLD', size: 100 });
    expect(soldOnly.items.every((v) => v.status === 'SOLD')).toBe(true);

    const rivalOnly = await sharedList(manager, { dealerId: rivalDealerId, size: 100 });
    expect(rivalOnly.totalElements).toBeGreaterThanOrEqual(2);
    expect(rivalOnly.items.every((v) => v.dealerId === rivalDealerId)).toBe(true);

    // Paging follows the shared PageResponse envelope.
    const firstPage = await sharedList(manager, { dealerId: rivalDealerId, page: 0, size: 1 });
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.totalElements).toBe(rivalOnly.totalElements);
  });

  test('DMS-21 / INV-01: deleted vehicles and inactive dealerships are never shared', async ({
    request, adminApi, rivalApi,
  }) => {
    const manager = await managerApi(request);
    const gone = await rivalApi.createVehicle();
    await expectStatus(await rivalApi.delete(`/api/v1/vehicles/${gone.id}`), 204);
    expect((await sharedList(manager, { q: gone.vin })).totalElements).toBe(0);
    await expectError(await manager.get(`${SHARED}/${gone.id}`), 404, 'NOT_FOUND');

    const dealer = await createDealership(adminApi, 'E2E Shared Inactive');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.shared.inactive');
    const parked = await owner.api.createVehicle();
    expect((await sharedList(manager, { q: parked.vin })).totalElements).toBe(1);

    // PATCH replaces the whole record, so the stored registration details are sent back unchanged.
    const current = await (await adminApi.get(`/api/v1/admin/dealers/${dealer.id}`)).json();
    await expectStatus(await adminApi.patch(`/api/v1/admin/dealers/${dealer.id}`, { ...current, active: false }), 200);
    expect((await sharedList(manager, { q: parked.vin })).totalElements).toBe(0);
    await expectError(await manager.get(`${SHARED}/${parked.id}`), 404, 'NOT_FOUND');
  });

  test('DMS-21 / INV-02: a sales member is refused with the shared-inventory message', async ({
    staff2Api, rivalApi,
  }) => {
    const { inStock } = await rivalStock(rivalApi);
    for (const path of [SHARED, `${SHARED}/${inStock.id}`, `${SHARED}/${inStock.id}/photos`]) {
      const res = await staff2Api.get(path);
      await expectError(res, 403, 'FORBIDDEN');
      expect((await res.json()).message).toBe(SHARED_DENIED);
    }
  });

  test('DMS-21 / INV-02: the owner of an inactive dealership is refused with the shared-inventory message', async ({
    request, adminApi, rivalApi,
  }) => {
    const { inStock } = await rivalStock(rivalApi);
    const dealer = await createDealership(adminApi, 'E2E Shared Caller Inactive');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.shared.caller');
    await expectStatus(await owner.api.get(SHARED), 200);

    // PATCH replaces the whole record, so the stored registration details are sent back unchanged.
    const current = await (await adminApi.get(`/api/v1/admin/dealers/${dealer.id}`)).json();
    await expectStatus(await adminApi.patch(`/api/v1/admin/dealers/${dealer.id}`, { ...current, active: false }), 200);
    for (const path of [SHARED, `${SHARED}/${inStock.id}`, `${SHARED}/${inStock.id}/photos`]) {
      const res = await owner.api.get(path);
      await expectError(res, 403, 'FORBIDDEN');
      expect((await res.json()).message).toBe(SHARED_DENIED);
    }
  });

  test('DMS-21 / INV-02: the platform admin has no access to the shared inventory', async ({ adminApi }) => {
    await expectError(await adminApi.get(SHARED), 403, 'FORBIDDEN');
  });

  test('DMS-21 / INV-03: the own-inventory endpoints still answer 404 for another dealership\'s vehicle', async ({
    request, rivalApi,
  }) => {
    const manager = await managerApi(request);
    const { inStock } = await rivalStock(rivalApi);
    // Readable through the shared view…
    await expectStatus(await manager.get(`${SHARED}/${inStock.id}`), 200);
    // …but never through the own routes, which keep hiding its existence.
    await expectError(await manager.get(`/api/v1/vehicles/${inStock.id}`), 404, 'NOT_FOUND');
    await expectError(await manager.get(`/api/v1/vehicles/${inStock.id}/photos`), 404, 'NOT_FOUND');
    await expectError(
      await manager.patch(`/api/v1/vehicles/${inStock.id}`, { ...inStock, listPrice: 1 }), 404, 'NOT_FOUND');
    await expectError(await manager.delete(`/api/v1/vehicles/${inStock.id}`), 404, 'NOT_FOUND');
  });
});

// DMS-26 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md): the owner or a
// manager lets a sales member see other dealerships' inventory, or stops it, per member. Owners
// and managers always see it. Each spec uses its own dealership so the seeded tiers stay unchanged.
test.describe('DMS-26 shared inventory access for sales members', () => {
  const ACCESS = (username: string) => `/api/v1/dealer/members/${encodeURIComponent(username)}/shared-inventory`;

  async function accessOf(api: Api, username: string) {
    const res = await api.get('/api/v1/members');
    await expectStatus(res, 200);
    return ((await res.json()) as { username: string; sharedInventoryAccess?: boolean }[])
      .find((m) => m.username === username)?.sharedInventoryAccess;
  }

  test('DMS-26 / INV-06: an owner allows a sales member, who then sees the shared inventory, and stops it again', async ({
    request, adminApi,
  }) => {
    const dealer = await createDealership(adminApi, 'E2E Shared Grant');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.grant.owner');
    const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.grant.sales');

    expect(((await meOf(owner.api)) as { sharedInventoryAccess?: boolean }).sharedInventoryAccess).toBe(true);
    expect(((await meOf(sales.api)) as { sharedInventoryAccess?: boolean }).sharedInventoryAccess).toBe(false);
    expect(await accessOf(owner.api, owner.username)).toBe(true);
    expect(await accessOf(owner.api, sales.username)).toBe(false);
    const denied = await sales.api.get(SHARED);
    await expectError(denied, 403, 'FORBIDDEN');
    expect((await denied.json()).message).toBe(SHARED_DENIED);

    await expectStatus(await owner.api.put(ACCESS(sales.username), { allowed: true }), 204);
    // The same token works on the next request: access is read from the membership each time.
    await expectStatus(await sales.api.get(SHARED), 200);
    expect(((await meOf(sales.api)) as { sharedInventoryAccess?: boolean }).sharedInventoryAccess).toBe(true);
    expect(await accessOf(owner.api, sales.username)).toBe(true);

    const audit = await owner.api.get('/api/v1/dealer/audit', { entityType: 'MEMBERSHIP' });
    await expectStatus(audit, 200);
    const rows = (await audit.json()).items as { fieldSummary: Record<string, unknown> }[];
    expect(rows.some((r) => r.fieldSummary?.username === sales.username && r.fieldSummary?.sharedInventoryAccess === true),
      JSON.stringify(rows)).toBe(true);

    await expectStatus(await owner.api.put(ACCESS(sales.username), { allowed: false }), 204);
    await expectError(await sales.api.get(SHARED), 403, 'FORBIDDEN');
  });

  test('DMS-26 / INV-07: only an owner or manager sets it, and only on a sales member', async ({ request, adminApi }) => {
    const dealer = await createDealership(adminApi, 'E2E Shared Grant Rules');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.grant2.owner');
    const manager = await addMember(request, adminApi, dealer.id, owner, 'MANAGER', 'e2e.grant2.manager');
    const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.grant2.sales');
    const other = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.grant2.other');

    // A manager may allow a sales member.
    await expectStatus(await manager.api.put(ACCESS(sales.username), { allowed: true }), 204);
    await expectStatus(await sales.api.get(SHARED), 200);
    // Owners and managers always have it, so their access cannot be set.
    await expectError(await owner.api.put(ACCESS(manager.username), { allowed: false }), 400, 'VALIDATION');
    await expectError(await manager.api.put(ACCESS(owner.username), { allowed: false }), 400, 'VALIDATION');
    // A sales member cannot change anyone's access, even with access of their own.
    await expectError(await sales.api.put(ACCESS(other.username), { allowed: true }), 403, 'FORBIDDEN');
    await expectError(await other.api.get(SHARED), 403, 'FORBIDDEN');
    // Another dealership's member is not found; a missing body value is refused.
    await expectError(await owner.api.put(ACCESS(env.staff2.username), { allowed: true }), 404, 'NOT_FOUND');
    expect((await owner.api.put(ACCESS(other.username), {})).status()).toBe(400);
  });
});
