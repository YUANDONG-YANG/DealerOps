import { test, expect } from '../../support/fixtures';
import { expectError, expectStatus, today, type Api, type Vehicle } from '../../support/api';

// DMS-32, DMS-33 and DMS-34
// (requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md, decisions 5 to 7):
// the tax rate is picked per sale from the offered rates, the dealer names their own fee lines, and money taken at the till
// goes on the sale's payment ledger so one balance is due everywhere.

async function sell(api: Api, v: Vehicle, body: Record<string, unknown>) {
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn: today(), version: v.version, buyerName: 'E2E Fees Buyer', titleStatus: 'CLEAN', ...body,
  });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle;
}

async function ledgerOf(api: Api, vehicleId: number) {
  const res = await api.get(`/api/v1/vehicles/${vehicleId}/payments`);
  await expectStatus(res, 200);
  return (await res.json()) as { soldTotal: number; paidTotal: number; balanceDue: number; items: unknown[] };
}

test.describe('DMS-32 tax rate picked per sale', () => {
  test('DMS-32 / TAX-01: the dealership default and the rates a sale may carry are published', async ({ staffApi }) => {
    const res = await staffApi.get('/api/v1/vehicles/sales-tax');
    await expectStatus(res, 200);
    const tax = await res.json();
    expect(tax).toMatchObject({ name: 'HST', rate: 0.13 });
    expect(tax.rates.map((r: { rate: number }) => r.rate)).toEqual([0, 0.05, 0.11, 0.12, 0.13, 0.14, 0.14975, 0.15]);
    expect(tax.rates).toContainEqual({ label: 'ON — HST', rate: 0.13, parts: [{ name: 'HST', rate: 0.13 }] });
    // A rate made of a federal and a provincial tax lists both.
    expect(tax.rates).toContainEqual({
      label: 'BC, MB — GST + PST', rate: 0.12, parts: [{ name: 'GST', rate: 0.05 }, { name: 'PST', rate: 0.07 }],
    });
  });

  test('DMS-32 / TAX-02: the sale is taxed at the rate it carries, and keeps it', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, { soldPrice: 20000, hstRate: 0.05 });
    expect(sold).toMatchObject({ soldHstRate: 0.05, soldHst: 1000, soldTotal: 21000 });
    expect(sold.soldTaxLines).toEqual([{ name: 'GST', rate: 0.05, amount: 1000 }]);

    // Omitted, the configured rate applies.
    const other = await staffApi.createVehicle();
    expect(await sell(staffApi, other, { soldPrice: 20000 })).toMatchObject({ soldHstRate: 0.13, soldHst: 2600 });
  });

  test('DMS-32 / TAX-03: every offered rate is charged exactly, rounded half away from zero', async ({ staffApi }) => {
    // Quebec's 14.975% carries five decimals and must be stored as sent.
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, { soldPrice: 1000, hstRate: 0.14975 });
    expect(sold).toMatchObject({ soldHstRate: 0.14975, soldHst: 149.75, soldTotal: 1149.75 });

    // 10,240.90 at 5% is 512.045, which rounds half away from zero to 512.05, not 512.04.
    const edge = await staffApi.createVehicle();
    expect(await sell(staffApi, edge, { soldPrice: 10240.90, hstRate: 0.05 })).toMatchObject({ soldHst: 512.05 });

    const exempt = await staffApi.createVehicle();
    expect(await sell(staffApi, exempt, { soldPrice: 1000, hstRate: 0 })).toMatchObject({ soldHstRate: 0, soldHst: 0, soldTotal: 1000 });
  });

  test('DMS-32 / TAX-06: GST and the provincial tax are charged and kept apart, each rounded on its own', async ({ staffApi }) => {
    // BC: GST 5% and PST 7% of 20,000.
    const bc = await staffApi.createVehicle();
    const bcSale = await sell(staffApi, bc, { soldPrice: 20000, hstRate: 0.12 });
    expect(bcSale).toMatchObject({ soldHstRate: 0.12, soldHst: 2400, soldTotal: 22400 });
    expect(bcSale.soldTaxLines).toEqual([
      { name: 'GST', rate: 0.05, amount: 1000 }, { name: 'PST', rate: 0.07, amount: 1400 },
    ]);
    expect((await staffApi.getVehicle(bc.id)).soldTaxLines).toEqual(bcSale.soldTaxLines);

    // QC on 10,240.90: GST 512.045 → 512.05 and QST 1,021.52978 → 1,021.53, so the tax is
    // 1,533.58; one combined 14.975% would round 1,533.5748 to 1,533.57 instead.
    const qc = await staffApi.createVehicle();
    const qcSale = await sell(staffApi, qc, { soldPrice: 10240.90, hstRate: 0.14975 });
    expect(qcSale.soldTaxLines).toEqual([
      { name: 'GST', rate: 0.05, amount: 512.05 }, { name: 'QST', rate: 0.09975, amount: 1021.53 },
    ]);
    expect(qcSale).toMatchObject({ soldHst: 1533.58, soldTotal: 11774.48 });
    // The balance due is against the same total.
    const ledger = await ledgerOf(staffApi, qc.id);
    expect(ledger).toMatchObject({ soldTotal: 11774.48, balanceDue: 11774.48 });
  });

  test('DMS-32 / TAX-04: a rate that is not offered is refused', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const path = `/api/v1/vehicles/${v.id}/sell`;
    const base = {
      soldOn: today(), soldPrice: 10000, version: v.version,
      buyerName: 'E2E Fees Buyer', titleStatus: 'CLEAN',
    };
    // A mistyped 1.3% or 130%, a rate between two offered ones, and a negative rate.
    for (const hstRate of [0.013, 1.3, 0.143, -0.13]) {
      const res = await staffApi.post(path, { ...base, hstRate });
      await expectError(res, 400, 'VALIDATION');
      expect((await res.json()).fieldErrors?.hstRate, String(hstRate)).toBeTruthy();
    }
    expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');
  });
});

test.describe('DMS-33 named fee lines', () => {
  test('DMS-33 / FEE-01: the lines are taxed with the price and keep the dealer\'s order', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, {
      soldPrice: 20000,
      fees: [{ name: 'Extended warranty', amount: 499 }, { name: 'Winter tires', amount: 850 }],
      hstRate: 0.13,
    });
    // 21,349 × 13% = 2,775.37; total 24,124.37.
    expect(sold).toMatchObject({ soldFeeTotal: 1349, soldHst: 2775.37, soldTotal: 24124.37 });
    expect(sold.soldFees).toEqual([
      { name: 'Extended warranty', amount: 499 },
      { name: 'Winter tires', amount: 850 },
    ]);
    // The order survives a re-read, not just the sale response.
    expect((await staffApi.getVehicle(v.id)).soldFees.map((f) => f.name))
      .toEqual(['Extended warranty', 'Winter tires']);
  });

  test('DMS-33 / FEE-02: twenty lines are allowed and the names are trimmed', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, {
      soldPrice: 1000,
      fees: [{ name: '  Spaced out  ', amount: 1 }, ...Array.from({ length: 19 }, (_, i) => ({ name: `Fee ${i}`, amount: 1 }))],
    });
    expect(sold.soldFees).toHaveLength(20);
    expect(sold.soldFees[0].name).toBe('Spaced out');
    expect(sold.soldFeeTotal).toBe(20);
  });
});

test.describe('DMS-34 money received and the balance due', () => {
  test('DMS-34 / DUE-01: the amount received lands on the sale ledger as one balance', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, {
      soldPrice: 20000, hstRate: 0.13, amountReceived: 2000, amountReceivedMethod: 'DEBIT',
    });
    expect(sold.soldTotal).toBe(22600);

    const ledger = await ledgerOf(staffApi, v.id);
    expect(ledger).toMatchObject({ soldTotal: 22600, paidTotal: 2000, balanceDue: 20600 });
    expect(ledger.items).toHaveLength(1);
    expect(ledger.items[0]).toMatchObject({ amount: 2000, method: 'DEBIT', paidOn: today() });
  });

  test('DMS-34 / DUE-02: nothing received leaves the whole total due and no payment', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    await sell(staffApi, v, { soldPrice: 20000, hstRate: 0.13 });
    const ledger = await ledgerOf(staffApi, v.id);
    expect(ledger).toMatchObject({ paidTotal: 0, balanceDue: 22600 });
    expect(ledger.items).toHaveLength(0);
  });

  test('DMS-34 / DUE-03: an amount above the total, or one with no method, rolls the whole sale back', async ({
    staffApi,
  }) => {
    const v = await staffApi.createVehicle();
    const path = `/api/v1/vehicles/${v.id}/sell`;
    const base = {
      soldOn: today(), soldPrice: 20000, hstRate: 0.13, version: v.version,
      buyerName: 'E2E Fees Buyer', titleStatus: 'CLEAN',
    };

    const noMethod = await staffApi.post(path, { ...base, amountReceived: 100 });
    await expectError(noMethod, 400, 'VALIDATION');
    expect((await noMethod.json()).fieldErrors?.amountReceivedMethod).toBeTruthy();

    // Over the total: the payment is refused inside the sale's transaction, so nothing is sold.
    await expectError(
      await staffApi.post(path, { ...base, amountReceived: 22600.01, amountReceivedMethod: 'CASH' }),
      400, 'VALIDATION');
    expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');

    // Exactly the total settles it.
    const settled = await staffApi.post(path, { ...base, amountReceived: 22600, amountReceivedMethod: 'CASH' });
    await expectStatus(settled, 200);
    expect((await ledgerOf(staffApi, v.id)).balanceDue).toBe(0);
  });

  test('DMS-34 / DUE-04: a sale that took money cannot be returned until the payment is removed', async ({
    staffApi,
  }) => {
    const v = await staffApi.createVehicle();
    const sold = await sell(staffApi, v, {
      soldPrice: 20000, hstRate: 0.13, amountReceived: 500, amountReceivedMethod: 'CASH',
    });
    await expectError(
      await staffApi.post(`/api/v1/vehicles/${v.id}/return-to-inventory`,
        { reason: 'DATA_ENTRY_ERROR', note: null, version: sold.version }),
      409, 'PAYMENTS_RECORDED');
  });
});

test.describe('CRM-21 a buyer created with the sale', () => {
  test('CRM-21 / BUY-01: the new customer is created, linked and marked PURCHASED', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const suffix = Date.now();
    const sold = await sell(staffApi, v, {
      soldPrice: 15000,
      buyerName: null,
      newCustomer: {
        name: `E2E Sale Buyer ${suffix}`,
        email: `e2e.sale.buyer.${suffix}@example.com`,
        phone: '403-555-0190',
        homeAddress: '9 Deal Street, Calgary, AB',
      },
    });
    expect(sold.linkedCustomer?.name).toBe(`E2E Sale Buyer ${suffix}`);
    const customer = await (await staffApi.get(`/api/v1/customers/${sold.linkedCustomer!.id}`)).json();
    expect(customer).toMatchObject({ status: 'PURCHASED', email: `e2e.sale.buyer.${suffix}@example.com` });
  });

  test('CRM-21 / BUY-02: a half-filled new customer is refused and creates nobody', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    // A name unique to this run, so the search below cannot be disturbed by a parallel spec.
    const name = `E2E No Phone ${Date.now()}`;
    const res = await staffApi.post(`/api/v1/vehicles/${v.id}/sell`, {
      soldOn: today(), soldPrice: 15000, version: v.version, titleStatus: 'CLEAN', buyerName: null,
      newCustomer: { name, email: `e2e.nophone.${Date.now()}@example.com`, phone: '', homeAddress: '1 Road' },
    });
    await expectError(res, 400, 'VALIDATION');
    expect((await staffApi.getVehicle(v.id)).status).toBe('IN_STOCK');
    // The sale and the customer share one transaction, so the refusal left nobody behind.
    const found = await (await staffApi.get('/api/v1/customers', { q: name })).json();
    expect(found.items).toHaveLength(0);
  });

  test('CRM-21 / BUY-03: naming an existing customer and a new one at once is refused', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const existing = await staffApi.createCustomer();
    const res = await staffApi.post(`/api/v1/vehicles/${v.id}/sell`, {
      soldOn: today(), soldPrice: 15000, version: v.version, titleStatus: 'CLEAN',
      buyerCustomerId: existing.id,
      newCustomer: { name: 'E2E Both', email: 'e2e.both@example.com', phone: '403-555-0191', homeAddress: '2 Road' },
    });
    await expectError(res, 400, 'VALIDATION');
    expect((await res.json()).fieldErrors?.newCustomer).toBeTruthy();
  });
});
