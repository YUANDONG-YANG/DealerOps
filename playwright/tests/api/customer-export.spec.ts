import { test, expect } from '../../support/fixtures';
import {
  addMember, bindOwner, createDealership, expectError, expectStatus, today, uniqueSuffix, type Api,
} from '../../support/api';

// CRM-17 / CUS-01: the dealership owner exports every active customer as a CSV
// (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md; design/14 §5).
// Each test uses a throwaway dealership so the export holds exactly the customers it created.

test.describe.configure({ timeout: 120_000 });

const EXPORT = '/api/v1/customers/export';
const HEADER = ['Name', 'Phone', 'Email', 'Address', 'Notes', 'Linked vehicles', 'Created'];
const BOM = [0xef, 0xbb, 0xbf];

/** RFC 4180 parser: quoted cells may hold commas, doubled quotes and line breaks; rows end in CRLF. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function exportOf(api: Api) {
  const res = await api.get(EXPORT);
  await expectStatus(res, 200);
  const bytes = await res.body();
  return { res, bytes, text: bytes.subarray(BOM.length).toString('utf8') };
}

test('CRM-17 / CUS-01 owner downloads every active customer as a quoted, formula-safe CSV', async ({
  request, adminApi, rivalApi,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Export Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const id = uniqueSuffix();

  const plain = await owner.api.createCustomer({ name: `E2E Plain ${id}`, notes: 'Prefers e-mail' });
  const formula = await owner.api.createCustomer({
    name: `=HYPERLINK("http://x.example","${id}")`,
    homeAddress: `-12 Oak St, "Unit 4"\nCalgary ${id}`,
    notes: `@SUM(1+1) ${id}`,
  });
  const buyer = await owner.api.createCustomer({ name: `E2E Buyer ${id}` });
  const kept = await owner.api.createVehicle();
  const dropped = await owner.api.createVehicle({ modelYear: 2018 });
  await expectStatus(await owner.api.put(`/api/v1/customers/${buyer.id}/vehicles/${kept.id}`), 200);
  // An unlinked vehicle is not one of the customer's vehicles any more.
  await expectStatus(await owner.api.put(`/api/v1/customers/${buyer.id}/vehicles/${dropped.id}`), 200);
  await expectStatus(await owner.api.delete(`/api/v1/customers/${buyer.id}/vehicles/${dropped.id}`), 204);
  const deleted = await owner.api.createCustomer({ name: `E2E Deleted ${id}` });
  await expectStatus(await owner.api.delete(`/api/v1/customers/${deleted.id}`), 204);
  const rival = await rivalApi.createCustomer({ name: `E2E Rival ${id}` });

  const { res, bytes, text } = await exportOf(owner.api);
  // The literal route is not read as a customer id, and the file is a dated UTF-8 CSV attachment.
  expect(res.headers()['content-type']).toMatch(/^text\/csv; charset=utf-8$/i);
  expect(res.headers()['content-disposition']).toBe(`attachment; filename="customers-${today()}.csv"`);
  expect([...bytes.subarray(0, 3)], 'UTF-8 byte order mark').toEqual(BOM);
  expect(text.endsWith('\r\n'), 'rows end in CRLF').toBe(true);

  const rows = parseCsv(text);
  expect(rows[0]).toEqual(HEADER);
  // Only this dealership's three active customers, newest first.
  const body = rows.slice(1);
  expect(body).toHaveLength(3);
  expect(text).not.toContain(deleted.name);
  expect(text).not.toContain(rival.name);
  expect(body.map((r) => r[2])).toEqual([buyer.email, formula.email, plain.email]);

  const [buyerRow, formulaRow, plainRow] = body;
  expect(plainRow).toEqual([
    plain.name, `'${plain.phone}`, plain.email, plain.homeAddress, 'Prefers e-mail', '', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  ]);
  // Only the active link, as "year make model (VIN)".
  expect(buyerRow[5]).toBe(`${kept.modelYear} ${kept.make} ${kept.model} (${kept.vin})`);
  expect(buyerRow[5]).not.toContain(dropped.vin);

  // Cells that start with = + - @ are prefixed with ' so a spreadsheet does not run them; commas,
  // quotes and line breaks survive RFC 4180 quoting.
  expect(formulaRow[0]).toBe(`'=HYPERLINK("http://x.example","${id}")`);
  expect(formulaRow[1]).toBe(`'${formula.phone}`);
  expect(formulaRow[3]).toBe(`'-12 Oak St, "Unit 4"\nCalgary ${id}`);
  expect(formulaRow[4]).toBe(`'@SUM(1+1) ${id}`);
  expect(text).toContain(`"'=HYPERLINK(""http://x.example"",""${id}"")"`);
});

test('CRM-17 / CUS-01 each export writes one CUSTOMER / EXPORT audit row with the count only', async ({
  request, adminApi,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Export Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const customers = [await owner.api.createCustomer(), await owner.api.createCustomer()];

  await exportOf(owner.api);

  const res = await owner.api.get('/api/v1/dealer/audit', { entityType: 'CUSTOMER', action: 'EXPORT', size: 50 });
  await expectStatus(res, 200);
  const rows = ((await res.json()) as {
    items: { entityId: number; actorUsername: string; fieldSummary: Record<string, unknown> | null }[];
  }).items;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ entityId: 0, actorUsername: owner.username, fieldSummary: { count: 2 } });
  // No personal value of any exported customer reaches the audit row.
  const raw = JSON.stringify(rows[0]);
  for (const c of customers)
    for (const value of [c.name, c.email, c.phone, c.homeAddress]) expect(raw).not.toContain(value);
});

test('CRM-17 / CUS-01 manager, sales member and platform admin get 403 and no audit row', async ({
  request, adminApi,
}) => {
  const dealer = await createDealership(adminApi, 'E2E Export Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const manager = await addMember(request, adminApi, dealer.id, owner, 'MANAGER');
  const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES');
  await owner.api.createCustomer();

  for (const member of [manager, sales]) {
    const res = await member.api.get(EXPORT);
    await expectError(res, 403, 'FORBIDDEN');
    expect((await res.json()).message).toBe('Only the dealership owner can do this.');
  }
  await expectError(await adminApi.get(EXPORT), 403, 'FORBIDDEN');

  const audit = await owner.api.get('/api/v1/dealer/audit', { entityType: 'CUSTOMER', action: 'EXPORT' });
  await expectStatus(audit, 200);
  expect(((await audit.json()) as { items: unknown[] }).items).toHaveLength(0);
});
