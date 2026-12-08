import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { Api, authHeaders, expectError, expectStatus } from '../../support/api';
import { env } from '../../support/env';

// Customer ID documents (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md,
// CRM-18, cases CUS-02 and CUS-03). Any member uploads; only the owner lists, downloads and deletes.

type Attachment = {
  id: number; customerId: number; fileName: string; contentType: string; sizeBytes: number; uploadedBy: string;
};
type AuditRow = { entityId: number; action: string; fieldSummary: Record<string, unknown> | null };

const attachments = (customerId: number) => `/api/v1/customers/${customerId}/attachments`;

function upload(request: APIRequestContext, api: Api, customerId: number, buffer: Buffer, name: string, mimeType: string) {
  return request.post(`${env.gatewayUrl}${attachments(customerId)}`, {
    headers: authHeaders(api.token),
    multipart: { file: { name, mimeType, buffer } },
  });
}

const png = () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pdf = () => Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

async function expectFileError(res: Awaited<ReturnType<APIRequestContext['post']>>) {
  const text = await res.text();
  expect(res.status(), text).toBe(400);
  const body = JSON.parse(text) as { code: string; fieldErrors?: Record<string, string> };
  expect(body.code).toBe('VALIDATION');
  expect(body.fieldErrors?.file, text).toBeTruthy();
}

test.describe('Customer ID documents', () => {
  test('CRM-18 / CUS-02: Sales uploads on a new customer but cannot list, download or delete', async ({ request, staffApi, staff2Api }) => {
    const customer = await staff2Api.createCustomer();
    const res = await upload(request, staff2Api, customer.id, png(), 'Driver licence.png', 'image/png');
    await expectStatus(res, 201);
    const file = (await res.json()) as Attachment;
    expect(file).toMatchObject({
      customerId: customer.id, fileName: 'Driver licence.png', contentType: 'image/png', sizeBytes: png().length,
      uploadedBy: env.staff2.username,
    });

    for (const denied of [
      await staff2Api.get(attachments(customer.id)),
      await staff2Api.get(`${attachments(customer.id)}/${file.id}/content`),
      await staff2Api.delete(`${attachments(customer.id)}/${file.id}`),
    ]) await expectError(denied, 403, 'FORBIDDEN');

    // The file is still there for the owner.
    const list = (await (await staffApi.get(attachments(customer.id))).json()) as Attachment[];
    expect(list.map((a) => a.id)).toEqual([file.id]);
  });

  test('CRM-18 / CUS-02: a Manager uploads but cannot list, download or delete', async ({ request, staff2Api }) => {
    const managerApi = await Api.as(request, env.manager.username, env.manager.password);
    const customer = await staff2Api.createCustomer();
    const res = await upload(request, managerApi, customer.id, png(), 'Manager upload.png', 'image/png');
    await expectStatus(res, 201);
    const file = (await res.json()) as Attachment;

    for (const denied of [
      await managerApi.get(attachments(customer.id)),
      await managerApi.get(`${attachments(customer.id)}/${file.id}/content`),
      await managerApi.delete(`${attachments(customer.id)}/${file.id}`),
    ]) {
      await expectError(denied, 403, 'FORBIDDEN');
      expect(((await denied.json()) as { message: string }).message).toBe('Only the dealership owner can do this.');
    }
  });

  test('CRM-18 / CUS-02: the Owner lists, downloads and deletes; the audit rows carry no file name', async ({ request, staffApi, staff2Api }) => {
    const customer = await staff2Api.createCustomer();
    const first = (await (await upload(request, staff2Api, customer.id, png(), 'passport.png', 'image/png')).json()) as Attachment;
    const res = await upload(request, staffApi, customer.id, pdf(), 'licence scan.pdf', 'image/png');
    await expectStatus(res, 201);
    const second = (await res.json()) as Attachment;
    // The stored type comes from the content, not from the type the client sent.
    expect(second.contentType).toBe('application/pdf');

    const list = (await (await staffApi.get(attachments(customer.id))).json()) as Attachment[];
    expect(list.map((a) => a.fileName)).toEqual(['licence scan.pdf', 'passport.png']);

    const download = await staffApi.get(`${attachments(customer.id)}/${first.id}/content`);
    await expectStatus(download, 200);
    expect(download.headers()['content-type']).toContain('image/png');
    expect(download.headers()['content-disposition']).toContain('passport.png');
    expect(download.headers()['cache-control']).toContain('no-store');
    expect(Buffer.compare(await download.body(), png())).toBe(0);

    await expectStatus(await staffApi.delete(`${attachments(customer.id)}/${first.id}`), 204);
    await expectError(await staffApi.get(`${attachments(customer.id)}/${first.id}/content`), 404, 'NOT_FOUND');
    await expectError(await staffApi.delete(`${attachments(customer.id)}/${first.id}`), 404, 'NOT_FOUND');
    const after = (await (await staffApi.get(attachments(customer.id))).json()) as Attachment[];
    expect(after.map((a) => a.id)).toEqual([second.id]);

    const audit = await staffApi.get('/api/v1/dealer/audit', { entityType: 'CUSTOMER_ATTACHMENT', entityId: first.id, size: 10 });
    await expectStatus(audit, 200);
    const text = await audit.text();
    const rows = (JSON.parse(text) as { items: AuditRow[] }).items;
    expect(rows.map((r) => r.action).sort()).toEqual(['CREATE', 'DELETE']);
    for (const row of rows) {
      expect(row.fieldSummary).toEqual({
        customerId: customer.id, attachmentId: first.id, contentType: 'image/png', sizeBytes: png().length,
      });
    }
    expect(text, 'audit rows never carry the file name').not.toContain('passport');
  });

  test('CRM-18 / CUS-03: a 6 MB file, a text file named .png and a fourth file are each 400 with a file error', async ({ request, staffApi }) => {
    const customer = await staffApi.createCustomer();
    const big = Buffer.concat([pdf(), Buffer.alloc(6 * 1024 * 1024)]);
    await expectFileError(await upload(request, staffApi, customer.id, big, 'big.pdf', 'application/pdf'));
    await expectFileError(await upload(request, staffApi, customer.id, Buffer.from('just some text'), 'id.png', 'image/png'));
    await expectFileError(await upload(request, staffApi, customer.id, Buffer.alloc(0), 'empty.png', 'image/png'));
    expect(await (await staffApi.get(attachments(customer.id))).json()).toEqual([]);

    for (let i = 0; i < 3; i++)
      await expectStatus(await upload(request, staffApi, customer.id, png(), `id-${i}.png`, 'image/png'), 201);
    await expectFileError(await upload(request, staffApi, customer.id, png(), 'fourth.png', 'image/png'));

    // A deleted file frees its place.
    const list = (await (await staffApi.get(attachments(customer.id))).json()) as Attachment[];
    expect(list).toHaveLength(3);
    await expectStatus(await staffApi.delete(`${attachments(customer.id)}/${list[0].id}`), 204);
    await expectStatus(await upload(request, staffApi, customer.id, png(), 'replacement.png', 'image/png'), 201);
  });

  test('CRM-18 / CUS-03: concurrent uploads cannot pass the three-file limit', async ({ request, staffApi }) => {
    const customer = await staffApi.createCustomer();
    for (let i = 0; i < 2; i++)
      await expectStatus(await upload(request, staffApi, customer.id, png(), `id-${i}.png`, 'image/png'), 201);

    // Four uploads at once race for the one free place; the server must let exactly one through.
    const results = await Promise.all(
      [0, 1, 2, 3].map((i) => upload(request, staffApi, customer.id, png(), `race-${i}.png`, 'image/png')));
    const created = results.filter((r) => r.status() === 201);
    expect(created, results.map((r) => r.status()).join(',')).toHaveLength(1);
    for (const res of results.filter((r) => r.status() !== 201)) {
      await expectFileError(res);
      expect(((await res.json()) as { fieldErrors: Record<string, string> }).fieldErrors.file)
        .toBe('A customer can have at most 3 ID documents.');
    }

    const list = (await (await staffApi.get(attachments(customer.id))).json()) as Attachment[];
    expect(list).toHaveLength(3);
  });

  test("CRM-18: another dealership's or a deleted customer is 404", async ({ request, staffApi, rivalApi }) => {
    const customer = await staffApi.createCustomer();
    const file = (await (await upload(request, staffApi, customer.id, png(), 'id.png', 'image/png')).json()) as Attachment;

    await expectError(await upload(request, rivalApi, customer.id, png(), 'id.png', 'image/png'), 404, 'NOT_FOUND');
    await expectError(await rivalApi.get(attachments(customer.id)), 404, 'NOT_FOUND');
    await expectError(await rivalApi.get(`${attachments(customer.id)}/${file.id}/content`), 404, 'NOT_FOUND');
    await expectError(await rivalApi.delete(`${attachments(customer.id)}/${file.id}`), 404, 'NOT_FOUND');

    await expectStatus(await staffApi.delete(`/api/v1/customers/${customer.id}`), 204);
    await expectError(await upload(request, staffApi, customer.id, png(), 'id.png', 'image/png'), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(attachments(customer.id)), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(`${attachments(customer.id)}/${file.id}/content`), 404, 'NOT_FOUND');
  });
});
