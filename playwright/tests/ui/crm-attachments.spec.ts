import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import {
  addMember, authHeaders, bindOwner, createDealership, customerBody, expectStatus, uniqueSuffix,
} from '../../support/api';
import { env } from '../../support/env';

// CRM-18 / CUS-02 and CUS-03: the ID documents field of the customer drawer
// (requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md). Each test uses a
// throwaway dealership so the seeded E2E Motors tiers stay untouched.

test.describe.configure({ timeout: 120_000 });
const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';
const OWNER_ONLY = 'Only the owner can view uploaded ID documents.';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');

// A later init script runs after an earlier one, so the last token set wins on the next load.
async function openCrmAs(page: Page, token: string) {
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto('/crm');
  await expect(page.getByRole('heading', { name: 'CRM', level: 1 })).toBeVisible(LOAD);
}

const drawerOf = (page: Page) => page.getByRole('dialog', { name: 'Customer' });
const idDocuments = (page: Page) => drawerOf(page).getByRole('group', { name: 'ID documents' });
const fileList = (page: Page) => idDocuments(page).getByRole('list', { name: 'ID document files' });

const attachmentsPath = (customerId: number) => `/api/v1/customers/${customerId}/attachments`;

async function seedFile(request: APIRequestContext, token: string, customerId: number, name: string) {
  const res = await request.post(`${env.gatewayUrl}${attachmentsPath(customerId)}`, {
    headers: authHeaders(token),
    multipart: { file: { name, mimeType: 'application/pdf', buffer: pdf } },
  });
  await expectStatus(res, 201);
}

/**
 * Holds the page's GET or POST of a customer's attachments: the server answers at once
 * (`answered`), but the page only sees that answer once the test calls `release`.
 */
async function holdAttachments(page: Page, customerId: number, method: 'GET' | 'POST') {
  let release!: () => void;
  let answer!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(`**${attachmentsPath(customerId)}`, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    const response = await route.fetch();
    answer();
    await released;
    await route.fulfill({ response });
  });
  return { answered, release };
}

async function openCustomer(page: Page, email: string) {
  await page.getByPlaceholder('Name / Email / Phone').fill(email);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('table.table tbody tr', { hasText: email }).getByRole('button', { name: 'Edit' }).click();
  await expect(drawerOf(page)).toBeVisible();
}

test('CRM-18 / CUS-02: Sales creates a customer with an ID image; the Owner downloads and deletes it', async ({ page, request, adminApi }) => {
  const dealer = await createDealership(adminApi, 'E2E ID Files Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const sales = await addMember(request, adminApi, dealer.id, owner, 'SALES');
  const customer = customerBody({ homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });

  // Sales picks the file on the create form; it waits until the customer is saved.
  await openCrmAs(page, sales.token);
  await page.getByRole('button', { name: 'Add customer' }).click();
  const drawer = drawerOf(page);
  await drawer.getByLabel('Name', { exact: true }).fill(customer.name);
  await drawer.getByLabel('Email', { exact: true }).fill(customer.email);
  await drawer.getByLabel('Phone', { exact: true }).fill(customer.phone);
  await drawer.getByLabel('Home address', { exact: true }).fill(customer.homeAddress);
  await drawer.getByLabel('Status', { exact: true }).selectOption({ label: 'Test drive' });
  await expect(idDocuments(page)).toContainText(OWNER_ONLY);
  await idDocuments(page).locator('input[type=file]').setInputFiles({ name: 'driver-licence.png', mimeType: 'image/png', buffer: png });
  await expect(fileList(page)).toContainText('driver-licence.png');

  const uploaded = page.waitForResponse((r) => /\/customers\/\d+\/attachments$/.test(r.url()) && r.request().method() === 'POST');
  await drawer.getByRole('button', { name: 'Save' }).click();
  expect((await uploaded).status()).toBe(201);
  await expect(drawer).toHaveCount(0);
  await expect(page.getByText('Customer added. 1 file uploaded.')).toBeVisible();

  // Sales reopens the customer: no list, only the note; a file added on edit uploads at once.
  await openCustomer(page, customer.email);
  await expect(idDocuments(page)).toContainText(OWNER_ONLY);
  await expect(fileList(page).getByRole('listitem')).toHaveCount(0);
  await idDocuments(page).locator('input[type=file]').setInputFiles({ name: 'insurance.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(idDocuments(page).getByRole('status')).toHaveText('1 file uploaded.');
  await expect(fileList(page).getByRole('listitem')).toHaveCount(0);

  // The Owner sees both files, downloads the image byte for byte and deletes it.
  await openCrmAs(page, owner.token);
  await openCustomer(page, customer.email);
  await expect(idDocuments(page)).not.toContainText(OWNER_ONLY);
  const file = fileList(page).getByRole('button', { name: 'driver-licence.png' });
  await expect(file).toBeVisible(LOAD);
  await expect(fileList(page).getByRole('button', { name: 'insurance.pdf' })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), file.click()]);
  expect(download.suggestedFilename()).toBe('driver-licence.png');
  expect(Buffer.compare(await readFile(await download.path()), png)).toBe(0);

  await fileList(page).getByRole('listitem').filter({ hasText: 'driver-licence.png' }).getByRole('button', { name: 'Delete' }).click();
  await expect(file).toHaveCount(0);
  await expect(fileList(page).getByRole('listitem')).toHaveCount(1);
});

test('CRM-18 / CUS-03: a picked file of the wrong type or over 5 MB is refused before upload', async ({ page, request, adminApi }) => {
  const dealer = await createDealership(adminApi, 'E2E ID Files Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const created = await owner.api.createCustomer({ homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });

  await openCrmAs(page, owner.token);
  await openCustomer(page, created.email);
  let posts = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && /\/attachments$/.test(r.url())) posts++; });
  await idDocuments(page).locator('input[type=file]').setInputFiles([
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an id') },
    { name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([pdf, Buffer.alloc(6 * 1024 * 1024)]) },
  ]);
  await expect(idDocuments(page)).toContainText('notes.txt: attach a PDF, JPEG or PNG file.');
  await expect(idDocuments(page)).toContainText('huge.pdf: a file must be 5 MB or smaller.');
  expect(posts, 'no upload for a refused file').toBe(0);
  await expect(fileList(page).getByRole('listitem')).toHaveCount(0);
});

test('CRM-18 / CUS-02: an upload made while the list is loading stays listed', async ({ page, request, adminApi }) => {
  const dealer = await createDealership(adminApi, 'E2E ID Files Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const customer = await owner.api.createCustomer({ homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });
  await seedFile(request, owner.token, customer.id, 'passport.pdf');

  // The list is read before the upload but reaches the page only after it.
  await openCrmAs(page, owner.token);
  const list = await holdAttachments(page, customer.id, 'GET');
  await openCustomer(page, customer.email);
  await list.answered;
  await idDocuments(page).locator('input[type=file]').setInputFiles({ name: 'driver-licence.png', mimeType: 'image/png', buffer: png });
  await expect(idDocuments(page).getByRole('status')).toHaveText('1 file uploaded.');
  list.release();

  // The late list adds the earlier file below the new one instead of replacing it.
  await expect(fileList(page).getByRole('listitem')).toHaveText([/driver-licence\.png/, /passport\.pdf/], LOAD);
  await expect(idDocuments(page).getByRole('status')).toHaveText('1 file uploaded.');
});

test("CRM-18 / CUS-02: switching customers never shows the previous customer's ID documents", async ({ page, request, adminApi }) => {
  const dealer = await createDealership(adminApi, 'E2E ID Files Dealer');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const first = await owner.api.createCustomer({ homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });
  const second = await owner.api.createCustomer({ homeAddress: `${uniqueSuffix()} Birch Lane, Calgary, AB` });
  await seedFile(request, owner.token, first.id, 'first-licence.pdf');
  await seedFile(request, owner.token, second.id, 'second-licence.pdf');

  // The first customer's list and an upload to it are both still on their way to the page.
  await openCrmAs(page, owner.token);
  const firstList = await holdAttachments(page, first.id, 'GET');
  const firstUpload = await holdAttachments(page, first.id, 'POST');
  await openCustomer(page, first.email);
  await firstList.answered;
  await idDocuments(page).locator('input[type=file]').setInputFiles({ name: 'first-insurance.pdf', mimeType: 'application/pdf', buffer: pdf });
  await firstUpload.answered;

  // Open the second customer in the same drawer, as an in-app /crm?customerId= link does.
  await page.evaluate((url) => {
    window.history.pushState({ ...window.history.state, idx: (window.history.state?.idx ?? 0) + 1 }, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, `/crm?customerId=${second.id}`);
  await expect(drawerOf(page).getByLabel('Email', { exact: true })).toHaveValue(second.email, LOAD);
  await expect(fileList(page).getByRole('listitem')).toHaveText([/second-licence\.pdf/], LOAD);

  // The first customer's late list, then its finished upload, leave the second customer's files alone.
  const firstListed = page.waitForResponse((r) => r.url().endsWith(attachmentsPath(first.id)) && r.request().method() === 'GET');
  firstList.release();
  await (await firstListed).finished();
  firstUpload.release();
  await expect(idDocuments(page).getByText('Add files')).toBeVisible(LOAD);
  await expect(fileList(page).getByRole('listitem')).toHaveText([/second-licence\.pdf/]);
  await expect(idDocuments(page).getByRole('status')).toHaveCount(0);

  // The upload still went to the customer it was made for.
  const res = await owner.api.get(attachmentsPath(first.id));
  await expectStatus(res, 200);
  const names = ((await res.json()) as { fileName: string }[]).map((f) => f.fileName).sort();
  expect(names).toEqual(['first-insurance.pdf', 'first-licence.pdf']);
});
