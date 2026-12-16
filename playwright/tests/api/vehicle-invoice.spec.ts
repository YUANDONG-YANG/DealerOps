import { test, expect } from '../../support/fixtures';
import { Api, bindOwner, createDealership, expectError, expectStatus, today, type TestDealership, type Vehicle } from '../../support/api';

// DMS-30 and DMS-33 (requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md
// decisions 6 and 9, and CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md decision 6): a sale
// records the dealer's own named fee lines and an optional discount; HST is on
// sold price + fees − discount, and the total, the payment ledger, revenue and gross profit use
// that pre-tax amount. /me carries the dealership's GST/HST registration number for the invoice.

type SaleVehicle = Vehicle;
type AuditRow = { action: string; fieldSummary: Record<string, unknown>; previous: Record<string, unknown> | null };

// 20,000 + 499.99 − 500 = 19,999.99 taxable; × 0.13 = 2,599.9987 → 2,600.00; total 22,599.99.
const SALE = {
  soldPrice: 20000,
  fees: [{ name: 'Office fee', amount: 499.99 }],
  discount: 500,
};

async function sell(api: Api, body: Record<string, unknown> = SALE) {
  const v = await api.createVehicle();
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn: today(), version: v.version, buyerName: 'E2E Invoice Buyer', titleStatus: 'CLEAN', ...body,
  });
  await expectStatus(res, 200);
  return (await res.json()) as SaleVehicle;
}

async function auditOf(api: Api, id: number) {
  const res = await api.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: id });
  await expectStatus(res, 200);
  return ((await res.json()) as { items: AuditRow[] }).items;
}

test.describe('DMS-30 fees, discount and invoice data', () => {
  test('DMS-30 / INVOICE-01: HST is on price + fees − discount and the ledger balance is against that total', async ({
    staffApi,
  }) => {
    const v = await sell(staffApi);
    expect(v).toMatchObject({
      status: 'SOLD', soldPrice: 20000, soldFeeTotal: 499.99, soldDiscount: 500, soldHst: 2600, soldTotal: 22599.99,
    });
    expect(v.soldFees).toEqual([{ name: 'Office fee', amount: 499.99 }]);
    expect(await staffApi.getVehicle(v.id)).toMatchObject({ soldFeeTotal: 499.99, soldDiscount: 500, soldTotal: 22599.99 });

    const path = `/api/v1/vehicles/${v.id}/payments`;
    await expectStatus(await staffApi.post(path, { amount: 1000, method: 'CASH', paidOn: today() }), 201);
    const ledger = await (await staffApi.get(path)).json();
    expect(ledger).toMatchObject({ soldTotal: 22599.99, paidTotal: 1000, balanceDue: 21599.99 });
    // A payment over the remaining balance is refused.
    await expectError(await staffApi.post(path, { amount: 21600, method: 'CASH', paidOn: today() }), 400, 'VALIDATION');

    const sale = (await auditOf(staffApi, v.id)).find((i) => i.action === 'SELL')!;
    // The dealer's own fee names stay out of the audit; only how many lines there were.
    expect(sale.fieldSummary).toMatchObject({ soldHst: 2600, soldFeeTotal: 499.99, soldFeeLines: 1, soldDiscount: 500 });
    expect(JSON.stringify(sale.fieldSummary)).not.toContain('Office fee');
  });

  test('DMS-30 / INVOICE-02: without fees or a discount the DMS-24 numbers are unchanged', async ({ staffApi }) => {
    const v = await sell(staffApi, { soldPrice: 18999.99 });
    expect(v).toMatchObject({ soldHst: 2470, soldTotal: 21469.99 });
    // An empty fee list and a zero discount are the same as none.
    const zero = await sell(staffApi, { soldPrice: 18999.99, fees: [], discount: 0 });
    expect(zero).toMatchObject({ soldHst: 2470, soldTotal: 21469.99 });
    for (const sale of [v, zero]) {
      expect(sale.soldFeeTotal ?? null).toBeNull();
      expect(sale.soldDiscount ?? null).toBeNull();
      expect(sale.soldFees).toEqual([]);
    }
  });

  test('DMS-30 / INVOICE-03: a bad fee line or a discount above price + fees is refused', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const path = `/api/v1/vehicles/${v.id}/sell`;
    const base = {
      soldOn: today(), soldPrice: 10000, version: v.version,
      buyerName: 'E2E Invoice Buyer', titleStatus: 'CLEAN',
    };
    for (const [field, extra] of [
      ['fees[0].amount', { fees: [{ name: 'Winter tires', amount: -1 }] }],
      ['fees[0].amount', { fees: [{ name: 'Winter tires', amount: 10.005 }] }],
      ['fees[0].name', { fees: [{ name: '   ', amount: 10 }] }],
      ['fees[0].name', { fees: [{ name: 'x'.repeat(61), amount: 10 }] }],
      ['fees', { fees: Array.from({ length: 21 }, (_, i) => ({ name: `Fee ${i}`, amount: 1 })) }],
      ['discount', { discount: -0.01 }],
      ['discount', { discount: 1.999 }],
      ['discount', { fees: [{ name: 'Office fee', amount: 100 }], discount: 10100.01 }],
    ] as const) {
      const res = await staffApi.post(path, { ...base, ...extra });
      await expectError(res, 400, 'VALIDATION');
      expect((await res.json()).fieldErrors?.[field], JSON.stringify(extra)).toBeTruthy();
    }
    // Nothing was sold; a discount equal to price + fees is allowed.
    expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');
    await expectStatus(await staffApi.post(path,
      { ...base, fees: [{ name: 'Office fee', amount: 100 }], discount: 10100 }), 200);
  });

  test('DMS-30 / INVOICE-04: revenue and gross profit use the pre-tax amount after fees and discount', async ({ request, adminApi }) => {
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

  test('DMS-30 / INVOICE-05: a return clears the fees and discount, keeps them in the audit, and archives the sale', async ({ staffApi }) => {
    const v = await sell(staffApi);
    await expectStatus(await staffApi.post(`/api/v1/vehicles/${v.id}/return-to-inventory`,
      { reason: 'DATA_ENTRY_ERROR', note: null, version: v.version }), 204);
    const back = (await staffApi.getVehicle(v.id)) as SaleVehicle;
    expect(back.status).toBe('IN_STOCK');
    expect(back.soldFeeTotal ?? null).toBeNull();
    expect(back.soldDiscount ?? null).toBeNull();
    expect(back.soldFees).toEqual([]);
    const item = (await auditOf(staffApi, v.id)).find((i) => i.action === 'RETURN')!;
    expect(item.previous).toMatchObject({ soldFeeTotal: 499.99, soldDiscount: 500, soldHst: 2600 });

    // The undone sale keeps what the buyer was charged, so the history is not lost (DMS-33).
    const returns = await staffApi.get(`/api/v1/vehicles/${v.id}/returns`);
    await expectStatus(returns, 200);
    const [archived] = await returns.json();
    expect(archived).toMatchObject({
      soldPrice: 20000, soldHst: 2600, soldFeeTotal: 499.99, soldDiscount: 500,
      soldTotal: 22599.99, soldTitleStatus: 'CLEAN',
    });
    expect(archived.soldFees).toEqual([{ name: 'Office fee', amount: 499.99 }]);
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
