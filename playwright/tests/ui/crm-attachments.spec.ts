import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { addMember, bindOwner, createDealership, customerBody, uniqueSuffix } from '../../support/api';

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
