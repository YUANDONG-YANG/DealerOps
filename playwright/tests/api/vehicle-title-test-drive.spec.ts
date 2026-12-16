import { test, expect } from '../../support/fixtures';
import {
  addMember, bindOwner, createDealership, expectError, expectStatus, today, vehicleBody, type Api,
} from '../../support/api';

// DMS-31, DMS-37 and CRM-22
// (requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md, decisions 1 to 4):
// a vehicle carries the title it was bought with and, once sold, the title and condition it was
// sold with; a test drive is its own record and claims nothing.

type AuditRow = { action: string; fieldSummary: Record<string, unknown>; previous: Record<string, unknown> | null };

async function auditOf(api: Api, id: number) {
  const res = await api.get('/api/v1/audit', { entityType: 'VEHICLE', entityId: id });
  await expectStatus(res, 200);
  return ((await res.json()) as { items: AuditRow[] }).items;
}

test.describe('DMS-31 vehicle title', () => {
  test('DMS-31 / TITLE-01: the title is required on create and comes back on the record', async ({ staffApi }) => {
    const { titleStatus, ...withoutTitle } = vehicleBody();
    expect(titleStatus).toBeTruthy();
    const refused = await staffApi.post('/api/v1/vehicles', withoutTitle);
    await expectError(refused, 400, 'VALIDATION');

    const v = await staffApi.createVehicle({ titleStatus: 'SALVAGE' });
    expect(v.titleStatus).toBe('SALVAGE');
    expect((await staffApi.getVehicle(v.id)).titleStatus).toBe('SALVAGE');
    const created = (await auditOf(staffApi, v.id)).find((i) => i.action === 'CREATE')!;
    expect(created.fieldSummary).toMatchObject({ titleStatus: 'SALVAGE' });
  });

  test('DMS-31 / TITLE-02: a sold vehicle locks the purchase title', async ({ staffApi }) => {
    const v = await staffApi.createVehicle({ titleStatus: 'REBUILT' });
    const sold = await staffApi.sellVehicle(v);
    // Every stored field is echoed back, so the title is the only thing that changes and the
    // refusal can only be about it. A partial body would clear repairCost and be refused anyway.
    const base = {
      make: sold.make, model: sold.model, modelYear: sold.modelYear, vin: sold.vin, source: sold.source,
      purchaseCost: sold.purchaseCost, addedOn: sold.addedOn, conditionCode: sold.conditionCode,
      repairCost: sold.repairCost, carfaxUrl: sold.carfaxUrl, version: sold.version,
    };
    await expectStatus(await staffApi.patch(`/api/v1/vehicles/${v.id}`, { ...base, titleStatus: 'REBUILT' }), 200);
    const res = await staffApi.patch(`/api/v1/vehicles/${v.id}`, { ...base, titleStatus: 'CLEAN' });
    await expectError(res, 409, 'SOLD_LOCKED');
    expect((await staffApi.getVehicle(v.id)).titleStatus).toBe('REBUILT');
  });

  test('DMS-31 / DMS-37 / TITLE-05: the sale keeps its own title and condition', async ({ staffApi }) => {
    // Bought AS_IS, sold CERTIFIED with a CLEAN title: the purchase side is untouched.
    const v = await staffApi.createVehicle({ conditionCode: 'AS_IS', titleStatus: 'AS_IS' });
    const sold = await staffApi.sellVehicle(v, 18900, today(), 'E2E Title Buyer', { conditionCode: 'CERTIFIED' });
    expect(sold).toMatchObject({
      conditionCode: 'AS_IS', titleStatus: 'AS_IS', soldTitleStatus: 'CLEAN', soldConditionCode: 'CERTIFIED',
    });
    const sale = (await auditOf(staffApi, v.id)).find((i) => i.action === 'SELL')!;
    expect(sale.fieldSummary).toMatchObject({ soldTitleStatus: 'CLEAN', soldConditionCode: 'CERTIFIED' });

    // Omitted, the sale takes the condition the vehicle was bought in.
    const plain = await staffApi.createVehicle({ conditionCode: 'AS_IS', titleStatus: 'AS_IS' });
    expect((await staffApi.sellVehicle(plain)).soldConditionCode).toBe('AS_IS');
  });

  test('DMS-31 / DMS-37 / TITLE-06: the owner corrects the sell title and condition, a sales member cannot', async ({
    request, adminApi,
  }) => {
    const dealer = await createDealership(adminApi, 'E2E Sell Title');
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.title.owner');
    const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES', 'e2e.title.sales');

    const v = await owner.api.createVehicle({ titleStatus: 'AS_IS' });
    const sold = await owner.api.sellVehicle(v);
    const path = `/api/v1/vehicles/${v.id}/sold-title`;

    // A sales member may not change a recorded sale.
    await expectError(await sales.api.patch(path, { titleStatus: 'REBUILT', version: sold.version }), 403, 'FORBIDDEN');

    // Neither field given is a validation error, and a stale version is a conflict.
    await expectError(await owner.api.patch(path, { version: sold.version }), 400, 'VALIDATION');
    await expectError(await owner.api.patch(path, { titleStatus: 'REBUILT', version: sold.version + 5 }),
      409, 'VERSION_CONFLICT');

    const patched = await owner.api.patch(path, { titleStatus: 'REBUILT', conditionCode: 'CERTIFIED', version: sold.version });
    await expectStatus(patched, 200);
    expect(await patched.json()).toMatchObject({ soldTitleStatus: 'REBUILT', soldConditionCode: 'CERTIFIED' });
    // The purchase side is never touched by this endpoint.
    expect((await owner.api.getVehicle(v.id)).titleStatus).toBe('AS_IS');

    const update = (await auditOf(owner.api, v.id)).find(
      (i) => i.action === 'UPDATE' && i.fieldSummary?.soldTitleStatus === 'REBUILT')!;
    expect(update.previous).toMatchObject({ soldTitleStatus: 'CLEAN' });
  });

  test('DMS-31 / TITLE-07: an in-stock vehicle has no sell title to correct', async ({ staffApi }) => {
    const v = await staffApi.createVehicle();
    await expectError(
      await staffApi.patch(`/api/v1/vehicles/${v.id}/sold-title`, { titleStatus: 'CLEAN', version: v.version }),
      400, 'VALIDATION');
  });
});

test.describe('CRM-22 test drives', () => {
  test('CRM-22 / TD-01: several customers test drive one in-stock vehicle and none of them holds it', async ({
    staffApi,
  }) => {
    const v = await staffApi.createVehicle();
    const first = await staffApi.createCustomer();
    const second = await staffApi.createCustomer();

    await staffApi.recordTestDrive(v.id, first.id, today(), 'Liked the handling');
    await staffApi.recordTestDrive(v.id, second.id);
    // The same customer may drive it again; a test drive is an event, not a claim.
    await staffApi.recordTestDrive(v.id, first.id);

    const list = await staffApi.get(`/api/v1/vehicles/${v.id}/test-drives`);
    await expectStatus(list, 200);
    const rows = await list.json();
    expect(rows).toHaveLength(3);
    expect(rows.map((t: { customerId: number }) => t.customerId).sort()).toEqual(
      [first.id, first.id, second.id].sort());
    expect(rows.some((t: { note: string | null }) => t.note === 'Liked the handling')).toBe(true);

    // The vehicle is still free: nobody owns it, and it is still in stock.
    const after = await staffApi.getVehicle(v.id);
    expect(after.status).toBe('IN_STOCK');
    expect(after.linkedCustomer ?? null).toBeNull();

    // It can then be sold to a third party, with no unlinking needed.
    const buyer = await staffApi.createCustomer();
    const sold = await staffApi.sellVehicle(after, 18900, today(), undefined, { buyerCustomerId: buyer.id, buyerName: null });
    expect(sold.linkedCustomer?.id).toBe(buyer.id);
  });

  test('CRM-22 / TD-02: a test drive sets TEST_DRIVE but never overwrites PURCHASED', async ({ staffApi }) => {
    const fresh = await staffApi.createCustomer();
    const v = await staffApi.createVehicle();
    await staffApi.recordTestDrive(v.id, fresh.id);
    expect((await (await staffApi.get(`/api/v1/customers/${fresh.id}`)).json()).status).toBe('TEST_DRIVE');

    const buyer = await staffApi.createCustomer({ status: 'PURCHASED' });
    const other = await staffApi.createVehicle();
    await staffApi.recordTestDrive(other.id, buyer.id);
    expect((await (await staffApi.get(`/api/v1/customers/${buyer.id}`)).json()).status).toBe('PURCHASED');
  });

  test('CRM-22 / TD-03: a sold vehicle, an unknown customer and a bad date are refused', async ({ staffApi }) => {
    const customer = await staffApi.createCustomer();
    const v = await staffApi.createVehicle({ addedOn: '2026-09-01' });

    await expectError(
      await staffApi.post(`/api/v1/vehicles/${v.id}/test-drives`, { customerId: 999999999, drivenOn: today() }),
      400, 'VALIDATION');
    const early = await staffApi.post(`/api/v1/vehicles/${v.id}/test-drives`,
      { customerId: customer.id, drivenOn: '2026-08-01' });
    await expectError(early, 400, 'VALIDATION');
    expect((await early.json()).fieldErrors?.drivenOn).toBeTruthy();
    await expectError(
      await staffApi.post(`/api/v1/vehicles/${v.id}/test-drives`, { customerId: customer.id, drivenOn: '2999-01-01' }),
      400, 'VALIDATION');

    await staffApi.sellVehicle(await staffApi.getVehicle(v.id));
    await expectError(
      await staffApi.post(`/api/v1/vehicles/${v.id}/test-drives`, { customerId: customer.id, drivenOn: today() }),
      409, 'SOLD_LOCKED');
  });

  test('CRM-22 / TD-04: the customer view lists their drives, and another dealership sees nothing', async ({
    staffApi, rivalApi,
  }) => {
    const customer = await staffApi.createCustomer();
    const one = await staffApi.createVehicle();
    const two = await staffApi.createVehicle();
    await staffApi.recordTestDrive(one.id, customer.id);
    await staffApi.recordTestDrive(two.id, customer.id);

    const mine = await staffApi.get(`/api/v1/customers/${customer.id}/test-drives`);
    await expectStatus(mine, 200);
    expect((await mine.json()).map((t: { vehicleId: number }) => t.vehicleId).sort()).toEqual([one.id, two.id].sort());

    // Another dealership's vehicle and customer are 404, not 403 (handbook tenancy rule).
    await expectError(await rivalApi.get(`/api/v1/vehicles/${one.id}/test-drives`), 404, 'NOT_FOUND');
    await expectError(await rivalApi.get(`/api/v1/customers/${customer.id}/test-drives`), 404, 'NOT_FOUND');
    const rivalCustomer = await rivalApi.createCustomer();
    await expectError(
      await rivalApi.post(`/api/v1/vehicles/${one.id}/test-drives`, { customerId: rivalCustomer.id, drivenOn: today() }),
      404, 'NOT_FOUND');
  });

  test('CRM-22 / TD-05: the audit records the drive without the note', async ({ staffApi }) => {
    const customer = await staffApi.createCustomer();
    const v = await staffApi.createVehicle();
    await staffApi.recordTestDrive(v.id, customer.id, today(), 'Mentioned a trade-in');

    const row = (await auditOf(staffApi, v.id)).find((i) => i.action === 'TEST_DRIVE')!;
    expect(row.fieldSummary).toMatchObject({ customerId: customer.id, hasNote: true });
    expect(JSON.stringify(row.fieldSummary)).not.toContain('trade-in');
  });
});
