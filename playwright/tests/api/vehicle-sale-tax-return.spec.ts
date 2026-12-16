import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { Api, bindOwner, createDealership, expectError, expectStatus, today, type Vehicle } from '../../support/api';
import { env } from '../../support/env';

// DMS-24 and DMS-25 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md).
// DMS-24: a sale stores 13% HST on the sold price and reports the customer's total; gross profit
// stays pre-tax. DMS-25: the owner or a manager returns a sold vehicle to inventory with a reason;
// the undone sale is kept in the vehicle's sale returns, the buyer link is removed, and a sale with
// recorded payments must have them removed first.

type SaleVehicle = Vehicle & { soldHst: number | null; soldTotal: number | null; soldBy: string | null; soldToName: string | null };
type SaleReturn = {
  id: number; reason: string; note: string | null; soldOn: string; soldPrice: number; soldHst: number | null;
  soldBy: string | null; buyerCustomerId: number | null; soldToName: string | null; returnedBy: string; returnedAt: string;
};

function managerApi(request: APIRequestContext) {
  return Api.as(request, env.manager.username, env.manager.password);
}

async function sold(api: Api, soldPrice = 20000, buyer: { buyerCustomerId?: number; buyerName?: string } = { buyerName: 'E2E Walk-in Buyer' }) {
  const v = await api.createVehicle();
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN', soldOn: today(), soldPrice, version: v.version, ...buyer });
  await expectStatus(res, 200);
  return (await res.json()) as SaleVehicle;
}

function returnBody(v: { version: number }, reason = 'CUSTOMER_RETURN', note: string | null = null) {
  return { reason, note, version: v.version };
}

async function returns(api: Api, id: number) {
  const res = await api.get(`/api/v1/vehicles/${id}/returns`);
  await expectStatus(res, 200);
  return (await res.json()) as SaleReturn[];
}

test.describe('DMS-24 sale HST', () => {
  test('DMS-24 / SALE-01: the sale stores 13% HST and the customer total', async ({ staffApi }) => {
    const tax = await staffApi.get('/api/v1/vehicles/sales-tax');
    await expectStatus(tax, 200);
    expect(await tax.json()).toMatchObject({ name: 'HST', rate: 0.13 });

    const v = await sold(staffApi, 18999.99);
    // 18,999.99 × 0.13 = 2,469.9987, rounded to the cent.
    expect(v).toMatchObject({ status: 'SOLD', soldPrice: 18999.99, soldHst: 2470, soldTotal: 21469.99 });
    expect(await staffApi.getVehicle(v.id)).toMatchObject({ soldHst: 2470, soldTotal: 21469.99 });

    const audit = await staffApi.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: v.id });
    const sell = ((await audit.json()).items as { action: string; fieldSummary: Record<string, unknown> }[])
      .find((i) => i.action === 'SELL')!;
    expect(sell.fieldSummary.soldHst).toBe(2470);
  });

  test('DMS-24 / SALE-02: HST is not part of gross profit or revenue', async ({ request, adminApi }) => {
    // A fresh dealership keeps the report totals to this one sale.
    const dealer = await createDealership(adminApi, 'E2E HST Report');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.hst.owner');
    const v = await sold(owner.api, 20000);
    expect(v.soldHst).toBe(2600);
    const report = await owner.api.get('/api/v1/vehicles/report/sales');
    await expectStatus(report, 200);
    // vehicleBody defaults: purchase cost 14,200 and repair cost 800.
    expect(await report.json()).toMatchObject({ soldCount: 1, revenue: 20000, grossProfit: 5000 });
  });
});

test.describe('DMS-25 return to inventory', () => {
  test('DMS-25 / RETURN-01: a manager returns a sold vehicle; the sale is kept and the buyer unlinked', async ({
    request, staffApi,
  }) => {
    const manager = await managerApi(request);
    const customer = await staffApi.createCustomer({ status: 'PURCHASED' });
    const v = await sold(staffApi, 20000, { buyerCustomerId: customer.id });
    expect(v.linkedCustomer?.id).toBe(customer.id);

    const res = await manager.post(`/api/v1/vehicles/${v.id}/return-to-inventory`,
      returnBody(v, 'FINANCING_NOT_APPROVED', 'Bank declined the loan'));
    await expectStatus(res, 204);

    const back = (await staffApi.getVehicle(v.id)) as SaleVehicle;
    expect(back.status).toBe('IN_STOCK');
    // Null fields may be omitted from the response.
    for (const key of ['soldOn', 'soldPrice', 'soldHst', 'soldTotal', 'soldBy', 'soldToName', 'linkedCustomer'] as const) {
      expect(back[key] ?? null, key).toBeNull();
    }
    expect(back.version).toBeGreaterThan(v.version);

    const history = await returns(staffApi, v.id);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      reason: 'FINANCING_NOT_APPROVED', note: 'Bank declined the loan', soldOn: v.soldOn, soldPrice: 20000,
      soldHst: 2600, soldTaxLines: [{ name: 'HST', rate: 0.13, amount: 2600 }],
      soldBy: env.staff.username, buyerCustomerId: customer.id, soldToName: customer.name,
      returnedBy: env.manager.username,
    });

    // The customer record stays; only the link to the returned vehicle is gone.
    const reread = await staffApi.get(`/api/v1/customers/${customer.id}`);
    expect(((await reread.json()) as { linkedVehicles: unknown[] }).linkedVehicles).toEqual([]);

    const audit = await staffApi.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: v.id });
    // The vehicle's history also lists the removed buyer link (UNLINK) from the same return.
    const items = (await audit.json()).items as { action: string; fieldSummary: Record<string, unknown>; actorUsername: string }[];
    expect(items.map((i) => i.action)).toContain('UNLINK');
    const item = items.find((i) => i.action === 'RETURN');
    expect(item).toMatchObject({
      action: 'RETURN', actorUsername: env.manager.username,
      fieldSummary: { status: 'IN_STOCK', returnReason: 'FINANCING_NOT_APPROVED', hasNote: true },
    });
    expect(JSON.stringify(item)).not.toContain('Bank declined');

    // Back in stock, it can be sold again, and a second return is kept as well.
    const again = await staffApi.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN',
      soldOn: today(), soldPrice: 21000, version: back.version, buyerName: 'Second Buyer',
    });
    await expectStatus(again, 200);
    await expectStatus(await manager.post(`/api/v1/vehicles/${v.id}/return-to-inventory`,
      returnBody(await again.json(), 'DATA_ENTRY_ERROR')), 204);
    expect((await returns(staffApi, v.id)).map((r) => r.reason)).toEqual(['DATA_ENTRY_ERROR', 'FINANCING_NOT_APPROVED']);
  });

  test('DMS-25 / RETURN-02: missing reason, OTHER without a note, stale version and an in-stock vehicle are refused', async ({
    staffApi,
  }) => {
    const v = await sold(staffApi);
    const path = `/api/v1/vehicles/${v.id}/return-to-inventory`;

    expect((await staffApi.post(path, { version: v.version })).status()).toBe(400);
    const other = await staffApi.post(path, returnBody(v, 'OTHER', '  '));
    await expectError(other, 400, 'VALIDATION');
    expect((await other.json()).fieldErrors?.note).toBeTruthy();
    await expectError(await staffApi.post(path, returnBody({ version: v.version - 1 })), 409, 'VERSION_CONFLICT');

    const inStock = await staffApi.createVehicle();
    await expectError(await staffApi.post(`/api/v1/vehicles/${inStock.id}/return-to-inventory`, returnBody(inStock)),
      400, 'VALIDATION');

    // Nothing was returned by the refused calls.
    expect((await staffApi.getVehicle(v.id)).status).toBe('SOLD');
    expect(await returns(staffApi, v.id)).toEqual([]);
  });

  test('DMS-25 / RETURN-03: a sale with payments is returned only after they are removed', async ({ staffApi }) => {
    const v = await sold(staffApi);
    const payment = await staffApi.post(`/api/v1/vehicles/${v.id}/payments`, { amount: 1000, method: 'CASH', paidOn: today() });
    await expectStatus(payment, 201);
    const path = `/api/v1/vehicles/${v.id}/return-to-inventory`;
    await expectError(await staffApi.post(path, returnBody(v)), 409, 'PAYMENTS_RECORDED');

    const ledger = (await (await staffApi.get(`/api/v1/vehicles/${v.id}/payments`)).json()) as { items: { id: number }[] };
    await expectStatus(await staffApi.delete(`/api/v1/vehicles/${v.id}/payments/${ledger.items[0].id}`), 200);
    const current = await staffApi.getVehicle(v.id);
    await expectStatus(await staffApi.post(path, returnBody(current)), 204);
  });

  test('DMS-25 / RETURN-04: sales members and other dealerships cannot return a vehicle', async ({ staffApi, staff2Api, rivalApi }) => {
    const v = await sold(staffApi);
    const path = `/api/v1/vehicles/${v.id}/return-to-inventory`;
    await expectError(await staff2Api.post(path, returnBody(v)), 403, 'FORBIDDEN');
    await expectError(await rivalApi.post(path, returnBody(v)), 404, 'NOT_FOUND');
    await expectError(await rivalApi.get(`/api/v1/vehicles/${v.id}/returns`), 404, 'NOT_FOUND');
    // A sales member still reads the history of their own dealership's vehicle.
    expect(await returns(staff2Api, v.id)).toEqual([]);
    expect((await staffApi.getVehicle(v.id)).status).toBe('SOLD');
  });
});
