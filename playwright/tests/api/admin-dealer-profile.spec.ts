import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
  Api, authHeaders, addMember, bindOwner, expectError, expectStatus, randomDigits, registrationDetails, uniqueSuffix,
} from '../../support/api';
import { env } from '../../support/env';

// Admin dealership registration details, phone search and attachments (requirements/iteration-3/
// CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md, DLR-01–DLR-07).

type AdminDealer = {
  id: number; legalName: string; contactPhone: string; version: number; active: boolean;
  dealerNumber: string | null; hstNumber: string | null; mailingAddress: string | null;
  employeeCount: number | null; adminNotes: string | null; attachmentCount: number;
};
type Attachment = { id: number; dealerId: number; fileName: string; contentType: string; sizeBytes: number };
type AuditRow = { action: string; fieldSummary: Record<string, unknown> | null };

const DEALERS = '/api/v1/admin/dealers';

function dealerBody(overrides: Record<string, unknown> = {}) {
  const id = uniqueSuffix();
  return {
    legalName: `E2E Registration ${id}`,
    contactPhone: `(587) 555-${randomDigits(4)}`,
    contactEmail: `e2e.registration.${id}@example.com`,
    contactAddress: '10 Lot Road, Calgary, AB',
    ...registrationDetails(),
    employeeCount: 12,
    adminNotes: 'Signed the platform agreement in person.',
    ...overrides,
  };
}

async function createDealer(adminApi: Api, overrides: Record<string, unknown> = {}) {
  const res = await adminApi.post(DEALERS, dealerBody(overrides));
  await expectStatus(res, 201);
  return (await res.json()) as AdminDealer;
}

function patchBody(dealer: AdminDealer, overrides: Record<string, unknown> = {}) {
  return {
    version: dealer.version, legalName: dealer.legalName, contactPhone: dealer.contactPhone,
    contactEmail: `e2e.patch.${uniqueSuffix()}@example.com`, contactAddress: '10 Lot Road, Calgary, AB',
    active: dealer.active, logoDataUrl: null, dealerNumber: dealer.dealerNumber, hstNumber: dealer.hstNumber,
    mailingAddress: dealer.mailingAddress, employeeCount: dealer.employeeCount, adminNotes: dealer.adminNotes,
    ...overrides,
  };
}

async function fieldErrors(res: Awaited<ReturnType<Api['post']>>, status: number, code: string) {
  const text = await res.text();
  expect(res.status(), text).toBe(status);
  const body = JSON.parse(text) as { code: string; fieldErrors?: Record<string, string> };
  expect(body.code).toBe(code);
  return body.fieldErrors ?? {};
}

function upload(request: APIRequestContext, api: Api, dealerId: number, buffer: Buffer, name: string, mimeType: string) {
  return request.post(`${env.gatewayUrl}${DEALERS}/${dealerId}/attachments`, {
    headers: authHeaders(api.token),
    multipart: { file: { name, mimeType, buffer } },
  });
}

const pdf = () => Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test.describe('Admin dealership registration details', () => {
  test('DLR-01 / DLR-02 / DLR-03: create stores every detail, normalizes the HST number and audits the fields', async ({ adminApi }) => {
    const body = dealerBody({ hstNumber: ` ${randomDigits(9)} rt 0001 ` });
    const res = await adminApi.post(DEALERS, body);
    await expectStatus(res, 201);
    const created = (await res.json()) as AdminDealer;
    expect(created).toMatchObject({
      dealerNumber: body.dealerNumber, mailingAddress: body.mailingAddress, employeeCount: 12,
      adminNotes: body.adminNotes, attachmentCount: 0,
      hstNumber: body.hstNumber.replace(/\s/g, '').toUpperCase(),
    });
    expect(await (await adminApi.get(`${DEALERS}/${created.id}`)).json()).toMatchObject({ dealerNumber: body.dealerNumber });

    const audit = await adminApi.get('/api/v1/admin/audit', { entityType: 'DEALER', entityId: created.id, size: 10 });
    await expectStatus(audit, 200);
    const row = ((await audit.json()) as { items: AuditRow[] }).items.find((r) => r.action === 'CREATE');
    // The audit keeps the values, with notes only as a flag; the dealership log drops even that flag (Q3).
    expect(row?.fieldSummary).toMatchObject({
      dealerNumber: body.dealerNumber, hstNumber: created.hstNumber, mailingAddress: body.mailingAddress,
      employeeCount: 12, adminNotes: true,
    });
  });

  test('DLR-01 / DLR-02 / DLR-03: create without a dealer number, HST number or mailing address is rejected', async ({ adminApi }) => {
    for (const field of ['dealerNumber', 'hstNumber', 'mailingAddress']) {
      for (const value of [undefined, '', '   ']) {
        const errors = await fieldErrors(await adminApi.post(DEALERS, dealerBody({ [field]: value })), 400, 'VALIDATION');
        expect(Object.keys(errors).map((k) => k.toLowerCase()), `${field}=${JSON.stringify(value)}`)
          .toContain(field.toLowerCase());
      }
    }
  });

  test('DLR-02: an HST number that is not nine digits, RT and four digits is rejected', async ({ adminApi }) => {
    for (const hstNumber of ['12345RT0001', '123456789RP0001', '123456789RT001', 'ABCDEFGHIRT0001']) {
      const errors = await fieldErrors(await adminApi.post(DEALERS, dealerBody({ hstNumber })), 400, 'VALIDATION');
      expect(errors.hstNumber, hstNumber).toBe('Enter a valid HST number (123456789 RT 0001).');
    }
  });

  test('DLR-01: a dealer number in use by another dealership is 409; a deleted dealership frees it', async ({ adminApi }) => {
    const first = await createDealer(adminApi);
    const errors = await fieldErrors(
      await adminApi.post(DEALERS, dealerBody({ dealerNumber: first.dealerNumber })), 409, 'DUP_DEALER_NUMBER');
    expect(errors.dealerNumber).toBe('Another dealership already uses this dealer number.');

    // An edit that moves another dealership onto the number is refused the same way.
    const second = await createDealer(adminApi);
    await expectError(await adminApi.patch(`${DEALERS}/${second.id}`,
      patchBody(second, { dealerNumber: first.dealerNumber })), 409, 'DUP_DEALER_NUMBER');

    await expectStatus(await adminApi.delete(`${DEALERS}/${first.id}`), 204);
    await createDealer(adminApi, { dealerNumber: first.dealerNumber });
  });

  test('DLR-04 / DLR-05: staff number and notes are range- and length-checked; blank notes are stored as null', async ({ adminApi }) => {
    await expectError(await adminApi.post(DEALERS, dealerBody({ employeeCount: -1 })), 400, 'VALIDATION');
    await expectError(await adminApi.post(DEALERS, dealerBody({ employeeCount: 10000 })), 400, 'VALIDATION');
    await expectError(await adminApi.post(DEALERS, dealerBody({ adminNotes: 'x'.repeat(2001) })), 400, 'VALIDATION');
    // The API omits null fields.
    const created = await createDealer(adminApi, { employeeCount: null, adminNotes: '   ' });
    expect(created).not.toHaveProperty('employeeCount');
    expect(created).not.toHaveProperty('adminNotes');
  });

  test('DLR-01–DLR-05: an edit updates the details but cannot clear a stored registration field', async ({ adminApi }) => {
    const dealer = await createDealer(adminApi);
    const next = registrationDetails();
    const res = await adminApi.patch(`${DEALERS}/${dealer.id}`, patchBody(dealer, {
      ...next, employeeCount: 3, adminNotes: null,
    }));
    await expectStatus(res, 200);
    const saved = (await res.json()) as AdminDealer;
    expect(saved).toMatchObject({
      dealerNumber: next.dealerNumber, hstNumber: next.hstNumber.replace(/\s/g, ''),
      mailingAddress: next.mailingAddress, employeeCount: 3,
    });
    expect(saved).not.toHaveProperty('adminNotes');

    // The number of staff, like the notes, can be cleared.
    const cleared = await adminApi.patch(`${DEALERS}/${dealer.id}`, patchBody(saved, { employeeCount: null }));
    await expectStatus(cleared, 200);
    expect(await cleared.json()).not.toHaveProperty('employeeCount');
    const latest = (await (await adminApi.get(`${DEALERS}/${dealer.id}`)).json()) as AdminDealer;

    for (const field of ['dealerNumber', 'hstNumber', 'mailingAddress']) {
      const errors = await fieldErrors(
        await adminApi.patch(`${DEALERS}/${dealer.id}`, patchBody(latest, { [field]: '  ' })), 400, 'VALIDATION');
      expect(errors[field], field).toBe('Must not be blank.');
    }
  });

  test('DLR-01–DLR-06: the owner profile and the buyer site never show the registration details, and the notes stay private', async ({ request, adminApi, staffApi }) => {
    const profile = await staffApi.get('/api/v1/dealer/profile');
    await expectStatus(profile, 200);
    const body = (await profile.json()) as Record<string, unknown>;
    for (const key of ['dealerNumber', 'hstNumber', 'mailingAddress', 'employeeCount', 'adminNotes', 'attachmentCount']) {
      expect(body, key).not.toHaveProperty(key);
    }

    // Notes are recorded only as a flag, so the dealership's own audit log cannot read them.
    const dealer = await createDealer(adminApi, { adminNotes: `Private note ${uniqueSuffix()}` });
    const audit = await adminApi.get('/api/v1/admin/audit', { entityType: 'DEALER', entityId: dealer.id, size: 10 });
    expect(JSON.stringify(await audit.json())).not.toContain('Private note');

    // The public buyer-site card of the dealership carries none of them either.
    const shop = await request.get(`${env.gatewayUrl}/api/v1/public/dealers/${dealer.id}/inventory`);
    await expectStatus(shop, 200);
    const card = await shop.text();
    for (const value of [dealer.dealerNumber!, dealer.hstNumber!, dealer.mailingAddress!, 'Private note']) {
      expect(card, value).not.toContain(value);
    }
    for (const key of ['dealerNumber', 'hstNumber', 'mailingAddress', 'employeeCount', 'adminNotes', 'attachmentCount']) {
      expect(card, key).not.toContain(`"${key}"`);
    }
  });

  test('DLR-01–DLR-05 / Q3: the dealership activity log shows its own registration details but never the admin notes', async ({ request, adminApi }) => {
    const firstNote = `Private note ${uniqueSuffix()}`;
    const dealer = await createDealer(adminApi, { employeeCount: 12, adminNotes: firstNote });
    const owner = await bindOwner(request, adminApi, dealer.id, 'e2e.audit-owner');
    const manager = await addMember(request, adminApi, dealer.id, owner, 'MANAGER', 'e2e.audit-manager');
    const updated = { ...registrationDetails(), mailingAddress: `PO Box ${uniqueSuffix()}, Calgary, AB` };
    const secondNote = `New private note ${uniqueSuffix()}`;
    await expectStatus(await adminApi.patch(`${DEALERS}/${dealer.id}`, patchBody(dealer, {
      ...updated, employeeCount: 18, adminNotes: secondNote,
    })), 200);

    for (const member of [owner, manager]) {
      const response = await member.api.get('/api/v1/dealer/audit', { entityType: 'DEALER', entityId: dealer.id, size: 50 });
      await expectStatus(response, 200);
      const rows = ((await response.json()) as { items: (AuditRow & { previous?: Record<string, unknown> | null })[] }).items;
      // The dealership's own registration details are visible, old and new...
      const update = rows.find((r) => r.action === 'UPDATE')!;
      expect(update.fieldSummary).toMatchObject({
        dealerNumber: updated.dealerNumber, hstNumber: updated.hstNumber.replace(/\s/g, ''),
        mailingAddress: updated.mailingAddress, employeeCount: 18,
      });
      expect(update.previous).toMatchObject({ dealerNumber: dealer.dealerNumber, hstNumber: dealer.hstNumber });
      // ...but the admin's notes are not, not even whether there are any.
      for (const row of rows) {
        expect(row.fieldSummary ?? {}).not.toHaveProperty('adminNotes');
        expect(row.previous ?? {}).not.toHaveProperty('adminNotes');
      }
      const text = JSON.stringify(rows);
      expect(text).not.toContain(firstNote);
      expect(text).not.toContain(secondNote);
    }

    // The platform log keeps the notes flag for the admin.
    const platform = await adminApi.get('/api/v1/admin/audit', { entityType: 'DEALER', entityId: dealer.id, size: 10 });
    const update = ((await platform.json()) as { items: AuditRow[] }).items.find((r) => r.action === 'UPDATE');
    expect(update?.fieldSummary).toMatchObject({ adminNotes: true });
  });

  test('DLR-01–DLR-07: dealer users cannot read or change the admin dealership endpoints', async ({ request, adminApi, staffApi }) => {
    const dealer = await createDealer(adminApi);
    await expectError(await staffApi.get(DEALERS), 403, 'FORBIDDEN');
    await expectError(await staffApi.get(`${DEALERS}/${dealer.id}`), 403, 'FORBIDDEN');
    await expectError(await staffApi.get(`${DEALERS}/${dealer.id}/attachments`), 403, 'FORBIDDEN');
    await expectError(await upload(request, staffApi, dealer.id, pdf(), 'a.pdf', 'application/pdf'), 403, 'FORBIDDEN');
  });
});

test.describe('Admin dealership search', () => {
  test('DLR-07: the search matches the name or the phone, compared digits only', async ({ adminApi }) => {
    const digits = randomDigits(4);
    const dealer = await createDealer(adminApi, { contactPhone: `(587) 555-${digits}` });
    const found = async (q: string) => {
      const res = await adminApi.get(DEALERS, { q, size: 50 });
      await expectStatus(res, 200);
      return ((await res.json()) as { items: AdminDealer[] }).items.some((d) => d.id === dealer.id);
    };
    for (const q of [`587555${digits}`, `587-555-${digits}`, `(587) 555 ${digits}`, `555${digits}`, dealer.legalName.slice(-8)]) {
      expect(await found(q), q).toBe(true);
    }
    // Other digits do not match this phone.
    expect(await found(`999${digits}1`)).toBe(false);
    // Fewer than three digits never trigger the phone match, only the name.
    expect(await found(digits.slice(0, 2).split('').join('-'))).toBe(false);
  });
});

test.describe('Admin dealership attachments', () => {
  test('DLR-06: upload, list, download and delete a PDF and a PNG', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    const res = await upload(request, adminApi, dealer.id, pdf(), 'OMVIC certificate.pdf', 'application/pdf');
    await expectStatus(res, 201);
    const file = (await res.json()) as Attachment;
    expect(file).toMatchObject({ dealerId: dealer.id, fileName: 'OMVIC certificate.pdf', contentType: 'application/pdf', sizeBytes: pdf().length });

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await expectStatus(await upload(request, adminApi, dealer.id, png, 'hst.png', 'image/png'), 201);

    const list = (await (await adminApi.get(`${DEALERS}/${dealer.id}/attachments`)).json()) as Attachment[];
    expect(list.map((a) => a.fileName)).toEqual(['hst.png', 'OMVIC certificate.pdf']);
    expect(((await (await adminApi.get(`${DEALERS}/${dealer.id}`)).json()) as AdminDealer).attachmentCount).toBe(2);

    const download = await adminApi.get(`${DEALERS}/${dealer.id}/attachments/${file.id}/content`);
    await expectStatus(download, 200);
    expect(download.headers()['content-type']).toContain('application/pdf');
    expect(download.headers()['content-disposition']).toContain('OMVIC certificate.pdf');
    expect(Buffer.compare(await download.body(), pdf())).toBe(0);

    await expectStatus(await adminApi.delete(`${DEALERS}/${dealer.id}/attachments/${file.id}`), 204);
    await expectError(await adminApi.get(`${DEALERS}/${dealer.id}/attachments/${file.id}/content`), 404, 'NOT_FOUND');
    const after = (await (await adminApi.get(`${DEALERS}/${dealer.id}/attachments`)).json()) as Attachment[];
    expect(after.map((a) => a.fileName)).toEqual(['hst.png']);

    // The audit rows name the dealership and the file in their summary, never the bytes.
    const audit = await adminApi.get('/api/v1/admin/audit', { entityType: 'DEALER_ATTACHMENT', entityId: file.id, size: 10 });
    const rows = ((await audit.json()) as { items: AuditRow[] }).items;
    expect(rows.map((r) => r.action).sort()).toEqual(['CREATE', 'DELETE']);
    expect(rows.every((r) => r.fieldSummary?.dealerId === dealer.id
      && r.fieldSummary?.fileName === 'OMVIC certificate.pdf')).toBe(true);
  });

  test('DLR-06: other file types, empty files and files over 10 MB are rejected', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    await expectError(await upload(request, adminApi, dealer.id, Buffer.from('MZ\x90\x00binary'), 'tool.exe', 'application/octet-stream'),
      415, 'UNSUPPORTED_MEDIA_TYPE');
    await expectError(await upload(request, adminApi, dealer.id, Buffer.from('plain text'), 'notes.pdf', 'application/pdf'),
      415, 'UNSUPPORTED_MEDIA_TYPE');
    await expectError(await upload(request, adminApi, dealer.id, Buffer.alloc(0), 'empty.pdf', 'application/pdf'), 400, 'VALIDATION');
    const big = Buffer.concat([pdf(), Buffer.alloc(10 * 1024 * 1024 + 1024)]);
    await expectError(await upload(request, adminApi, dealer.id, big, 'big.pdf', 'application/pdf'), 400, 'VALIDATION');
    expect((await (await adminApi.get(`${DEALERS}/${dealer.id}/attachments`)).json())).toEqual([]);
  });

  test('DLR-06: a dealership holds at most 10 attachments', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    for (let i = 0; i < 10; i++) await expectStatus(await upload(request, adminApi, dealer.id, pdf(), `f${i}.pdf`, 'application/pdf'), 201);
    await expectError(await upload(request, adminApi, dealer.id, pdf(), 'eleven.pdf', 'application/pdf'), 400, 'VALIDATION');
  });
});

test.describe('Admin dealership edge cases', () => {
  test('DLR-07: phones written with dots, spaces or a leading +1 are found by their digits', async ({ adminApi }) => {
    for (const style of ['dots', 'plus', 'spaces']) {
      const d = randomDigits(4);
      const phone = style === 'dots' ? `587.555.${d}` : style === 'plus' ? `+1 587 555 ${d}` : `587 555 ${d}`;
      const dealer = await createDealer(adminApi, { contactPhone: phone });
      const res = await adminApi.get(DEALERS, { q: `587555${d}`, size: 50 });
      const items = ((await res.json()) as { items: AdminDealer[] }).items;
      expect(items.some((x) => x.id === dealer.id), phone).toBe(true);
    }
  });

  test('DLR-02: an HST number written with hyphens is accepted and stored without them', async ({ adminApi }) => {
    const digits = randomDigits(9);
    const created = await createDealer(adminApi, { hstNumber: `${digits}-rt-0001` });
    expect(created.hstNumber).toBe(`${digits}RT0001`);
  });

  test('DLR-01: dealer numbers differing only in case are the same number', async ({ adminApi }) => {
    const number = `e2e-case-${uniqueSuffix()}`.slice(0, 20);
    await createDealer(adminApi, { dealerNumber: number });
    await expectError(await adminApi.post(DEALERS, dealerBody({ dealerNumber: number.toUpperCase() })), 409, 'DUP_DEALER_NUMBER');
  });

  test('DLR-01–DLR-03: missing required fields are reported under their camelCase names', async ({ adminApi }) => {
    const body: Record<string, unknown> = dealerBody();
    delete body.dealerNumber; delete body.hstNumber; delete body.mailingAddress;
    const errors = await fieldErrors(await adminApi.post(DEALERS, body), 400, 'VALIDATION');
    expect(Object.keys(errors).sort()).toEqual(['dealerNumber', 'hstNumber', 'mailingAddress']);
  });

  test('DLR-06: a file name with non-ASCII characters downloads under that name', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    const name = '营业执照 Licence é.pdf';
    const res = await upload(request, adminApi, dealer.id, pdf(), name, 'application/pdf');
    await expectStatus(res, 201);
    const file = (await res.json()) as Attachment;
    expect(file.fileName).toBe(name);
    const download = await adminApi.get(`${DEALERS}/${dealer.id}/attachments/${file.id}/content`);
    await expectStatus(download, 200);
    expect(download.headers()['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent(name)}`);
  });

  test('DLR-06: a stored file name drops any folder path and keeps its last 255 characters', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    const longName = `${'a'.repeat(300)}-end.pdf`;
    const long = await upload(request, adminApi, dealer.id, pdf(), longName, 'application/pdf');
    await expectStatus(long, 201);
    expect(((await long.json()) as Attachment).fileName).toBe(longName.slice(-255));

    const nested = await upload(request, adminApi, dealer.id, pdf(), 'scans/2026/licence.pdf', 'application/pdf');
    await expectStatus(nested, 201);
    expect(((await nested.json()) as Attachment).fileName).toBe('licence.pdf');
  });

  test('DLR-06: a deleted dealership has no attachment routes; a bad id is 404 in the error envelope', async ({ request, adminApi }) => {
    const dealer = await createDealer(adminApi);
    await expectStatus(await adminApi.delete(`${DEALERS}/${dealer.id}`), 204);
    await expectError(await adminApi.get(`${DEALERS}/${dealer.id}/attachments`), 404, 'NOT_FOUND');
    await expectError(await upload(request, adminApi, dealer.id, pdf(), 'a.pdf', 'application/pdf'), 404, 'NOT_FOUND');
    await expectError(await adminApi.get(`${DEALERS}/999999999/attachments/1/content`), 404, 'NOT_FOUND');
  });
});
