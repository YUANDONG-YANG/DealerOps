import { test, expect } from '../../support/fixtures';
import { Api, bindOwner, createDealership, expectError, expectStatus, today, type TestDealership, type Vehicle } from '../../support/api';

// DMS-30 (requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md,
// decisions 6 and 9): a sale records an optional office fee and discount; HST is on
// sold price + office fee − discount, and the total, the payment ledger, revenue and gross profit
// use that pre-tax amount. /me carries the dealership's GST/HST registration number for the invoice.

type SaleVehicle = Vehicle & {
  soldHst: number | null; soldTotal: number | null; soldOfficeFee: number | null; soldDiscount: number | null;
};
type AuditRow = { action: string; fieldSummary: Record<string, unknown>; previous: Record<string, unknown> | null };

// 20,000 + 499.99 − 500 = 19,999.99 taxable; × 0.13 = 2,599.9987 → 2,600.00; total 22,599.99.
const SALE = { soldPrice: 20000, officeFee: 499.99, discount: 500 };

async function sell(api: Api, body: Record<string, unknown> = SALE) {
  const v = await api.createVehicle();
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn: today(), version: v.version, buyerName: 'E2E Invoice Buyer', ...body,
  });
  await expectStatus(res, 200);
  return (await res.json()) as SaleVehicle;
}

async function auditOf(api: Api, id: number) {
  const res = await api.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: id });
  await expectStatus(res, 200);
  return ((await res.json()) as { items: AuditRow[] }).items;
}

test.describe('DMS-30 office fee, discount and invoice data', () => {
  test('DMS-30 / INVOICE-01: HST is on price + office fee − discount and the ledger balance is against that total', async ({
    staffApi,
  }) => {
    const v = await sell(staffApi);
    expect(v).toMatchObject({
      status: 'SOLD', soldPrice: 20000, soldOfficeFee: 499.99, soldDiscount: 500, soldHst: 2600, soldTotal: 22599.99,
    });
    expect(await staffApi.getVehicle(v.id)).toMatchObject({ soldOfficeFee: 499.99, soldDiscount: 500, soldTotal: 22599.99 });

    const path = `/api/v1/vehicles/${v.id}/payments`;
    await expectStatus(await staffApi.post(path, { amount: 1000, method: 'CASH', paidOn: today() }), 201);
    const ledger = await (await staffApi.get(path)).json();
    expect(ledger).toMatchObject({ soldTotal: 22599.99, paidTotal: 1000, balanceDue: 21599.99 });
    // A payment over the remaining balance is refused.
    await expectError(await staffApi.post(path, { amount: 21600, method: 'CASH', paidOn: today() }), 400, 'VALIDATION');

    const sale = (await auditOf(staffApi, v.id)).find((i) => i.action === 'SELL')!;
    expect(sale.fieldSummary).toMatchObject({ soldHst: 2600, soldOfficeFee: 499.99, soldDiscount: 500 });
  });

  test('DMS-30 / INVOICE-02: without an office fee or discount the DMS-24 numbers are unchanged', async ({ staffApi }) => {
    const v = await sell(staffApi, { soldPrice: 18999.99 });
    expect(v).toMatchObject({ soldHst: 2470, soldTotal: 21469.99 });
    // Zero is the same as none.
    const zero = await sell(staffApi, { soldPrice: 18999.99, officeFee: 0, discount: 0 });
    expect(zero).toMatchObject({ soldHst: 2470, soldTotal: 21469.99 });
    for (const sale of [v, zero]) {
      expect(sale.soldOfficeFee ?? null).toBeNull();
      expect(sale.soldDiscount ?? null).toBeNull();
    }
  });

  test('DMS-30 / INVOICE-03: a negative or sub-cent amount and a discount above price + fee are refused', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const path = `/api/v1/vehicles/${v.id}/sell`;
    const base = { soldOn: today(), soldPrice: 10000, version: v.version, buyerName: 'E2E Invoice Buyer' };
    for (const [field, extra] of [
      ['officeFee', { officeFee: -1 }],
      ['discount', { discount: -0.01 }],
      ['officeFee', { officeFee: 10.005 }],
      ['discount', { discount: 1.999 }],
      ['discount', { officeFee: 100, discount: 10100.01 }],
    ] as const) {
      const res = await staffApi.post(path, { ...base, ...extra });
      await expectError(res, 400, 'VALIDATION');
      expect((await res.json()).fieldErrors?.[field], JSON.stringify(extra)).toBeTruthy();
    }
    // Nothing was sold; a discount equal to price + fee is allowed.
    expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');
    await expectStatus(await staffApi.post(path, { ...base, officeFee: 100, discount: 10100 }), 200);
  });

  test('DMS-30 / INVOICE-04: revenue and gross profit use the pre-tax amount after fee and discount', async ({ request, adminApi }) => {
    const dealer = await createDealership(adminApi, 'E2E Invoice Report');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.invoice.owner');
    await sell(owner.api);
    const report = await owner.api.get('/api/v1/vehicles/report/sales');
    await expectStatus(report, 200);
    // vehicleBody defaults: purchase cost 14,200 and repair cost 800.
    const body = await report.json();
    expect(body).toMatchObject({ soldCount: 1, revenue: 19999.99, grossProfit: 4999.99 });
    expect(body.salespeople.find((s: { username: string }) => s.username === owner.username))
      .toMatchObject({ revenue: 19999.99 });
  });

  test('DMS-30 / INVOICE-05: a return clears the office fee and discount and keeps them in the audit', async ({ staffApi }) => {
    const v = await sell(staffApi);
    await expectStatus(await staffApi.post(`/api/v1/vehicles/${v.id}/return-to-inventory`,
      { reason: 'DATA_ENTRY_ERROR', note: null, version: v.version }), 204);
    const back = (await staffApi.getVehicle(v.id)) as SaleVehicle;
    expect(back.status).toBe('IN_STOCK');
    expect(back.soldOfficeFee ?? null).toBeNull();
    expect(back.soldDiscount ?? null).toBeNull();
    const item = (await auditOf(staffApi, v.id)).find((i) => i.action === 'RETURN')!;
    expect(item.previous).toMatchObject({ soldOfficeFee: 499.99, soldDiscount: 500, soldHst: 2600 });
  });

  test('DMS-30 / INVOICE-06: /me carries the dealership GST/HST registration number', async ({ request, adminApi }) => {
    const dealer = (await createDealership(adminApi, 'E2E Invoice Me')) as TestDealership & { hstNumber: string };
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.invoice.me');
    const me = await owner.api.get('/api/v1/me');
    await expectStatus(me, 200);
    expect(dealer.hstNumber).toBeTruthy();
    expect((await me.json()).dealerHstNumber).toBe(dealer.hstNumber);
  });
});
