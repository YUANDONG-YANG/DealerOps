import { test, expect } from '../../support/fixtures';
import { type Api, expectError, expectStatus, randomDigits, vehicleBody, type Vehicle } from '../../support/api';

// Listing details on a vehicle (design/21 DMS-18) and the payment ledger of a sold vehicle
// (design/21 PAY-01 to PAY-04, contract §4.1 and §4.3c).

type Details = Vehicle & {
  mileageKm: number | null; exteriorColor: string | null; fuelType: string | null;
  stockNumber: string | null; listPrice: number | null;
};

type Ledger = {
  soldPrice: number; soldHst: number | null; soldTotal: number; paidTotal: number; balanceDue: number;
  items: { id: number; amount: number; method: string; paidOn: string; note: string | null }[];
};

type AuditPage = { items: { action: string; fieldSummary: Record<string, unknown> | null }[] };

const SOLD_ON = '2026-10-15';

function stock() {
  return `E2E${randomDigits(8)}`;
}

function patchBody(v: Details, overrides: Record<string, unknown> = {}) {
  return {
    make: v.make, model: v.model, modelYear: v.modelYear, vin: v.vin, source: v.source,
    purchaseCost: v.purchaseCost, addedOn: v.addedOn, conditionCode: v.conditionCode,
    repairCost: v.repairCost, carfaxUrl: v.carfaxUrl, mileageKm: v.mileageKm,
    exteriorColor: v.exteriorColor, fuelType: v.fuelType, stockNumber: v.stockNumber,
    listPrice: v.listPrice, version: v.version, ...overrides,
  };
}

test.describe('DMS-18: listing details', () => {
  test('create, search and edit stock number, mileage, colour, fuel type and list price', async ({ staffApi }) => {
    const stockNumber = stock();
    const v = (await staffApi.createVehicle({
      mileageKm: 45210, exteriorColor: 'Blue', fuelType: 'PLUGIN_HYBRID', stockNumber, listPrice: 18995.5,
    })) as Details;
    expect(v).toMatchObject({ mileageKm: 45210, exteriorColor: 'Blue', fuelType: 'PLUGIN_HYBRID', stockNumber, listPrice: 18995.5 });

    const search = await staffApi.get('/api/v1/vehicles', { q: stockNumber });
    await expectStatus(search, 200);
    const found = (await search.json()) as { items: { id: number }[] };
    expect(found.items.map((i) => i.id)).toEqual([v.id]);

    const res = await staffApi.patch(`/api/v1/vehicles/${v.id}`, patchBody(v, { mileageKm: 46000, fuelType: 'HYBRID', listPrice: 18500 }));
    await expectStatus(res, 200);
    expect(await res.json()).toMatchObject({ mileageKm: 46000, fuelType: 'HYBRID', listPrice: 18500, exteriorColor: 'Blue' });

    const audit = await staffApi.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: v.id });
    await expectStatus(audit, 200);
    const update = ((await audit.json()) as AuditPage).items.find((a) => a.action === 'UPDATE');
    expect(update?.fieldSummary).toMatchObject({ mileageKm: 46000, fuelType: 'HYBRID', listPrice: 18500 });
  });

  test('the details are optional and a patch without them clears them', async ({ staffApi }) => {
    const v = (await staffApi.createVehicle({ mileageKm: 1000, stockNumber: stock() })) as Details;
    const res = await staffApi.patch(`/api/v1/vehicles/${v.id}`, patchBody(v, {
      mileageKm: null, exteriorColor: null, fuelType: null, stockNumber: null, listPrice: null,
    }));
    await expectStatus(res, 200);
    const cleared = (await res.json()) as Details;
    expect(cleared.mileageKm ?? null).toBeNull();
    expect(cleared.stockNumber ?? null).toBeNull();
  });

  test('invalid details are rejected field by field', async ({ staffApi }) => {
    const stockNumber = stock();
    await staffApi.createVehicle({ stockNumber });

    for (const [field, value] of [['mileageKm', -1], ['listPrice', 1.234], ['listPrice', -5], ['stockNumber', stockNumber]] as const) {
      const res = await staffApi.post('/api/v1/vehicles', vehicleBody({ [field]: value }));
      const text = await res.text();
      expect(res.status(), `${field}=${value} → ${text}`).toBe(400);
      expect(JSON.parse(text).fieldErrors?.[field], text).toBeTruthy();
    }
  });

  test('a stock number in another dealership does not clash', async ({ staffApi, rivalApi }) => {
    const stockNumber = stock();
    await staffApi.createVehicle({ stockNumber });
    const rival = (await rivalApi.createVehicle({ stockNumber })) as Details;
    expect(rival.stockNumber).toBe(stockNumber);
  });

  test('the details are locked once the vehicle is sold', async ({ staffApi }) => {
    const v = (await staffApi.createVehicle({ mileageKm: 30000 })) as Details;
    const sold = (await sellForTest(staffApi, v)) as Details;
    await expectError(await staffApi.patch(`/api/v1/vehicles/${v.id}`, patchBody(sold, { mileageKm: 1 })), 409, 'SOLD_LOCKED');
  });
});

/** Sells a vehicle for 18000, naming the "Other" buyer every sale now needs (CR-D8). */
async function sellForTest(api: Api, v: Vehicle) {
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, { titleStatus: 'CLEAN',
    soldOn: SOLD_ON, soldPrice: 18000, version: v.version, buyerName: 'E2E Walk-in Buyer',
  });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle;
}

async function soldVehicle(api: Api) {
  return sellForTest(api, await api.createVehicle());
}

test.describe('PAY-01 to PAY-04: payments on a sold vehicle', () => {
  test('PAY-01: an unsold vehicle takes no payments', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    const res = await staffApi.post(`/api/v1/vehicles/${v.id}/payments`, { amount: 100, method: 'CASH', paidOn: SOLD_ON });
    expect(res.status(), await res.text()).toBe(400);
  });

  // DMS-24: the buyer owes the sold price plus 13% HST, so an $18,000 sale has a $20,340 total.
  test('PAY-02 / DMS-24: payments reduce the balance due on the HST-inclusive total; removing one restores it', async ({ staffApi }) => {
    const v = await soldVehicle(staffApi);
    const path = `/api/v1/vehicles/${v.id}/payments`;

    const empty = await staffApi.get(path);
    await expectStatus(empty, 200);
    expect(await empty.json()).toMatchObject({
      soldPrice: 18000, soldHst: 2340, soldTotal: 20340, paidTotal: 0, balanceDue: 20340, items: [],
    });

    const first = await staffApi.post(path, { amount: 5000, method: 'BANK_TRANSFER', paidOn: SOLD_ON, note: 'Deposit' });
    await expectStatus(first, 201);
    expect(await first.json()).toMatchObject({ paidTotal: 5000, balanceDue: 15340 });

    const second = await staffApi.post(path, { amount: 15340, method: 'FINANCING', paidOn: '2026-10-16' });
    await expectStatus(second, 201);
    const settled = (await second.json()) as Ledger;
    expect(settled.balanceDue).toBe(0);
    expect(settled.items).toHaveLength(2);

    const financing = settled.items.find((i) => i.method === 'FINANCING')!;
    const removed = await staffApi.delete(`${path}/${financing.id}`);
    await expectStatus(removed, 200);
    expect(await removed.json()).toMatchObject({ paidTotal: 5000, balanceDue: 15340 });
  });

  test('PAY-03: overpayment and out-of-range dates are rejected', async ({ staffApi }) => {
    const v = await soldVehicle(staffApi);
    const path = `/api/v1/vehicles/${v.id}/payments`;
    const cases: [Record<string, unknown>, string][] = [
      // One cent over the HST-inclusive total (DMS-24).
      [{ amount: 20340.01, method: 'CASH', paidOn: SOLD_ON }, 'amount'],
      [{ amount: 10, method: 'CASH', paidOn: '2026-10-14' }, 'paidOn'],
      [{ amount: 10, method: 'CASH', paidOn: '2099-01-01' }, 'paidOn'],
      [{ amount: 0, method: 'CASH', paidOn: SOLD_ON }, 'amount'],
    ];
    for (const [body, field] of cases) {
      const res = await staffApi.post(path, body);
      const text = await res.text();
      expect(res.status(), `${JSON.stringify(body)} → ${text}`).toBe(400);
      expect(JSON.parse(text).fieldErrors?.[field], text).toBeTruthy();
    }
    const ledger = (await (await staffApi.get(path)).json()) as Ledger;
    expect(ledger.items).toHaveLength(0);
  });

  test('PAY-04: payments are audited on the vehicle and hidden from other dealerships', async ({ staffApi, rivalApi }) => {
    const v = await soldVehicle(staffApi);
    const path = `/api/v1/vehicles/${v.id}/payments`;
    const added = (await (await staffApi.post(path, { amount: 2500, method: 'CASH', paidOn: SOLD_ON })).json()) as Ledger;
    await expectStatus(await staffApi.delete(`${path}/${added.items[0].id}`), 200);

    const audit = await staffApi.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: v.id });
    const summaries = ((await audit.json()) as AuditPage).items.map((a) => a.fieldSummary ?? {});
    expect(summaries.some((s) => s.paymentAdded === 2500 && s.paymentMethod === 'CASH')).toBe(true);
    expect(summaries.some((s) => s.paymentRemoved === 2500)).toBe(true);

    await expectError(await rivalApi.get(path), 404, 'NOT_FOUND');
    await expectError(await rivalApi.post(path, { amount: 1, method: 'CASH', paidOn: SOLD_ON }), 404, 'NOT_FOUND');
  });

  test('ROLE / PAY-02: a sales member records a payment but never reads or removes the ledger', async ({
    staffApi, staff2Api,
  }) => {
    const roleOf = async (api: Api) => {
      const res = await api.get('/api/v1/me');
      await expectStatus(res, 200);
      return ((await res.json()) as { dealerRole: string | null }).dealerRole ?? null;
    };
    // The ledger is owner-or-manager; recording a payment is every member's (role spec §3).
    expect(await roleOf(staffApi), 'the first seeded member leads the dealership').toMatch(/OWNER|MANAGER/);
    expect(await roleOf(staff2Api), 'the second seeded member is a sales member (tests/global.setup.ts)').toBe('SALES');

    const v = await soldVehicle(staffApi);
    const path = `/api/v1/vehicles/${v.id}/payments`;

    // A sales member gets back only the payment they recorded, not the ledger.
    const recorded = await staff2Api.post(path, { amount: 1500, method: 'CASH', paidOn: SOLD_ON, note: 'Deposit' });
    await expectStatus(recorded, 201);
    const item = (await recorded.json()) as Record<string, unknown>;
    expect(item).toMatchObject({ amount: 1500, method: 'CASH' });
    expect(item.items, 'a sales member is not sent the ledger').toBeUndefined();
    expect(item.balanceDue, 'a sales member is not sent the balance due').toBeUndefined();

    await expectError(await staff2Api.get(path), 403, 'FORBIDDEN');

    // The payment is in the ledger the owner reads, and only the owner can remove it.
    const ledger = (await (await staffApi.get(path)).json()) as Ledger;
    const added = ledger.items.find((i) => i.amount === 1500);
    expect(added, "the sales member's payment is in the ledger").toBeTruthy();
    await expectError(await staff2Api.delete(`${path}/${added!.id}`), 403, 'FORBIDDEN');
    await expectStatus(await staffApi.delete(`${path}/${added!.id}`), 200);
  });
});
