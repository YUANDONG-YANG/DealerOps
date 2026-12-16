import { test, expect } from '../../support/fixtures';
import { customerBody, expectError, expectStatus, today, type Api, type Customer } from '../../support/api';

// CRM-19 (requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md): a customer's
// status is TEST_DRIVE or PURCHASED. It is optional on the API (older customers and customers made
// from a lead have none), a patch without it keeps the stored value, the list filters by it, every
// change is audited, and a DMS sale to a CRM customer makes that customer PURCHASED.

type StatusCustomer = Customer & { status: string | null };
type ListPage = { items: { id: number; status: string | null }[]; totalElements: number };

async function getCustomer(api: Api, id: number) {
  const res = await api.get(`/api/v1/customers/${id}`);
  await expectStatus(res, 200);
  return (await res.json()) as StatusCustomer;
}

async function patchCustomer(api: Api, c: StatusCustomer, changes: Record<string, unknown>) {
  const res = await api.patch(`/api/v1/customers/${c.id}`, {
    version: c.version, name: c.name, email: c.email, phone: c.phone, homeAddress: c.homeAddress, ...changes,
  });
  await expectStatus(res, 200);
  return (await res.json()) as StatusCustomer;
}

test.describe('CRM-19 customer status API', () => {
  test('CRM-19 / CRM-01: create stores the status; a patch changes it and an omitted status keeps it', async ({ staffApi }) => {
    const created = await staffApi.createCustomer({ status: 'TEST_DRIVE' }) as StatusCustomer;
    expect(created.status).toBe('TEST_DRIVE');

    const purchased = await patchCustomer(staffApi, created, { status: 'PURCHASED' });
    expect(purchased.status).toBe('PURCHASED');
    const kept = await patchCustomer(staffApi, purchased, { notes: 'Kept the status' });
    expect(kept.status).toBe('PURCHASED');

    const audit = await staffApi.get('/api/v1/audit', { entityType: 'CUSTOMER', entityId: created.id });
    await expectStatus(audit, 200);
    const items = (await audit.json()).items as { action: string; fieldSummary: Record<string, unknown> }[];
    const statusChange = items.find((i) => i.action === 'UPDATE' && i.fieldSummary.status === 'PURCHASED');
    expect(statusChange, JSON.stringify(items)).toBeTruthy();
    expect(items.find((i) => i.action === 'CREATE')!.fieldSummary.status).toBe('TEST_DRIVE');
  });

  test('CRM-19 / CRM-02: a customer without a status stays valid, and an unknown status is refused', async ({ staffApi }) => {
    const plain = await staffApi.createCustomer() as StatusCustomer;
    // Null fields may be omitted from the response.
    expect(plain.status ?? null).toBeNull();
    const res = await staffApi.post('/api/v1/customers', customerBody({ status: 'BROWSING' }));
    expect(res.status(), await res.text()).toBe(400);
  });

  test('CRM-19 / CRM-03: the list shows the status and filters by it', async ({ staffApi }) => {
    const drive = await staffApi.createCustomer({ status: 'TEST_DRIVE' });
    const bought = await staffApi.createCustomer({ status: 'PURCHASED' });

    const res = await staffApi.get('/api/v1/customers', { q: drive.email });
    await expectStatus(res, 200);
    expect(((await res.json()) as ListPage).items[0].status).toBe('TEST_DRIVE');

    for (const [status, inside, outside] of [['TEST_DRIVE', drive, bought], ['PURCHASED', bought, drive]] as const) {
      const both = await staffApi.get('/api/v1/customers', { status, size: 100, q: inside.email });
      expect(((await both.json()) as ListPage).items.map((i) => i.id)).toEqual([inside.id]);
      const none = await staffApi.get('/api/v1/customers', { status, size: 100, q: outside.email });
      expect(((await none.json()) as ListPage).totalElements).toBe(0);
    }
  });

  test('CRM-19 / CRM-04: selling a car to a Test drive customer makes them Purchased', async ({ staffApi }) => {
    const customer = await staffApi.createCustomer({ status: 'TEST_DRIVE' });
    const vehicle = await staffApi.createVehicle();
    await expectStatus(await staffApi.put(`/api/v1/customers/${customer.id}/vehicles/${vehicle.id}`), 200);
    const current = await staffApi.getVehicle(vehicle.id);
    await expectStatus(await staffApi.post(`/api/v1/vehicles/${vehicle.id}/sell`, { titleStatus: 'CLEAN',
      soldOn: today(), soldPrice: 15000, version: current.version, buyerCustomerId: customer.id,
    }), 200);
    expect((await getCustomer(staffApi, customer.id)).status).toBe('PURCHASED');
  });

  test('CRM-19: another dealership cannot filter or read the customer', async ({ staffApi, rivalApi }) => {
    const customer = await staffApi.createCustomer({ status: 'PURCHASED' });
    await expectError(await rivalApi.get(`/api/v1/customers/${customer.id}`), 404, 'NOT_FOUND');
    const res = await rivalApi.get('/api/v1/customers', { status: 'PURCHASED', q: customer.email });
    expect(((await res.json()) as ListPage).totalElements).toBe(0);
  });
});
