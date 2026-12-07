import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { bindOwner, expectStatus, randomDigits, registrationDetails, uniqueSuffix, type Api } from '../../support/api';
import { env } from '../../support/env';

// Seeded dealers ("E2E Motors", "E2E Rival Autos") are only read here, never edited.

type Dealer = {
  id: number; legalName: string; contactPhone: string; contactEmail: string; contactAddress: string;
  staffCount: number | null; version: number; active: boolean;
  dealerNumber: string | null; hstNumber: string | null; mailingAddress: string | null;
  employeeCount: number | null; adminNotes: string | null;
};

function dealerBody() {
  const id = uniqueSuffix();
  return {
    legalName: `E2E Dealer ${id}`,
    contactPhone: `403-555-${randomDigits(4)}`,
    contactEmail: `e2e.dealer.${id}@example.com`,
    contactAddress: `${randomDigits(3)} Test Avenue, Calgary, AB`,
    ...registrationDetails(),
  };
}

async function createDealer(api: Api) {
  const res = await api.post('/api/v1/admin/dealers', dealerBody());
  await expectStatus(res, 201);
  return (await res.json()) as Dealer;
}

async function findDealer(api: Api, legalName: string) {
  const res = await api.get('/api/v1/admin/dealers', { q: legalName, page: 0, size: 10 });
  await expectStatus(res, 200);
  const body = (await res.json()) as { items: Dealer[] };
  return body.items.find((d) => d.legalName === legalName);
}

/** Types the name (or phone) into the dealership search and returns the matching table row. */
async function searchDealer(page: Page, legalName: string): Promise<Locator> {
  await page.getByPlaceholder('Dealership name').fill(legalName);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  return page.getByRole('row').filter({ has: page.getByRole('cell', { name: legalName, exact: true }) });
}

// "Owner" marks the dealerships that still need their first owner bound (CR role hierarchy §2).
// "Logins" counts active members; the staff number the admin enters is a separate field (DLR-04).
const COLUMNS = ['Name', 'Dealer no.', 'Contact', 'Logins', 'Owner'] as const;

/** Cell of a dealer row by column header; the header order is asserted in the UI-10 test. */
async function cellOf(_page: Page, row: Locator, column: (typeof COLUMNS)[number]) {
  return row.getByRole('cell').nth(COLUMNS.indexOf(column));
}

function formField(drawer: Locator, label: string) {
  return drawer
    .locator('.form-item', { has: drawer.page().getByText(label, { exact: true }) })
    .locator('input');
}

test.describe('Admin dealerships', () => {
  test('UI-10 DLR-01: dealer list shows name, dealer number, contact info and login count', async ({ adminPage: page, adminApi }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Admin' })).toBeVisible();
    const headers = page.locator('table.table').first().locator('thead th');
    await expect(headers).toHaveText([...COLUMNS, 'Actions']);

    const seeded = env.dealerA;
    // Compare with the stored values: the server may normalize the seeded phone number.
    const stored = await findDealer(adminApi, seeded.legalName);
    expect(stored, 'seeded dealer A exists').toBeDefined();
    const row = await searchDealer(page, seeded.legalName);
    await expect(row).toHaveCount(1);
    await expect(await cellOf(page, row, 'Contact')).toHaveText(`${stored!.contactPhone} / ${stored!.contactEmail}`);
    await expect(await cellOf(page, row, 'Dealer no.')).toHaveText(stored!.dealerNumber ?? '—');
    // The seed binds dealer A's owner first, so it never shows as ownerless.
    await expect(await cellOf(page, row, 'Owner')).toHaveText('Owner set', { timeout: 30_000 });
    // Dealer A is seeded with two staff; other suites may bind more, never fewer.
    const staffCount = await (await cellOf(page, row, 'Logins')).textContent();
    expect(staffCount?.trim()).toMatch(/^\d+$/);
    expect(Number(staffCount)).toBeGreaterThanOrEqual(seeded.staff.length);
  });

  test('UI-10: search filters the dealer list by name', async ({ adminPage: page, adminApi }) => {
    const dealer = await createDealer(adminApi);
    await page.goto('/admin');

    const row = await searchDealer(page, dealer.legalName);
    await expect(row).toHaveCount(1);
    await expect(await cellOf(page, row, 'Contact')).toHaveText(`${dealer.contactPhone} / ${dealer.contactEmail}`);
    // A brand-new dealership has no staff yet.
    await expect(await cellOf(page, row, 'Logins')).toHaveText('0');
    // Only rows matching the query are listed.
    const bodyRows = page.locator('table.table').first().locator('tbody tr');
    await expect(bodyRows).toHaveCount(1);
    await expect(page.getByRole('cell', { name: env.dealerB.legalName, exact: true })).toHaveCount(0);

    // A query that matches nothing shows an empty state.
    await page.getByPlaceholder('Dealership name').fill(`No Such Dealer ${uniqueSuffix()}`);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('No dealerships yet.')).toBeVisible();

    // Reset clears the query and lists dealerships again.
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByPlaceholder('Dealership name')).toHaveValue('');
    await expect(bodyRows.first()).toBeVisible();
    await expect(page.getByText('No dealerships yet.')).toHaveCount(0);
  });

  test('UI-11 AUTH-02 DLR-01: create dealership form requires every contact and registration field', async ({ adminPage: page, adminApi }) => {
    await page.goto('/admin');
    await page.getByRole('button', { name: 'New dealership' }).click();
    const drawer = page.getByRole('dialog', { name: 'New dealership' });
    await expect(drawer).toBeVisible();

    // The four contact fields and the three registration fields are marked required.
    for (const label of ['Legal name', 'Contact phone', 'Contact email', 'Contact address', 'Dealer number', 'HST number', 'Mailing address']) {
      await expect(drawer.locator('.form-label.form-required', { hasText: label })).toBeVisible();
    }

    let posted = false;
    page.on('request', (r) => {
      if (r.method() === 'POST' && /\/api\/v1\/admin\/dealers$/.test(r.url())) posted = true;
    });

    // Empty submit is rejected client-side.
    await drawer.getByRole('button', { name: 'Create' }).click();
    await expect(drawer.getByText('Check required fields')).toBeVisible();

    // Each missing field alone still blocks the submit.
    const body = dealerBody();
    const values: Record<string, string> = {
      'Legal name': body.legalName,
      'Contact phone': body.contactPhone,
      'Contact email': body.contactEmail,
      'Contact address': body.contactAddress,
      'Dealer number': body.dealerNumber,
      'HST number': body.hstNumber,
      'Mailing address': body.mailingAddress,
    };
    for (const missing of Object.keys(values)) {
      for (const [label, value] of Object.entries(values)) {
        await formField(drawer, label).fill(label === missing ? '' : value);
      }
      await drawer.getByRole('button', { name: 'Create' }).click();
      await expect(drawer.getByText('Check required fields'), `missing ${missing}`).toBeVisible();
      await expect(drawer).toBeVisible();
    }
    expect(posted, 'no create request is sent while a required field is empty').toBe(false);

    // The form holds typed values, so closing it asks before throwing them away.
    await drawer.getByRole('button', { name: 'Close' }).click();
    const discard = page.locator('.dialog').filter({ hasText: 'Unsaved changes' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: 'Discard' }).click();
    await expect(drawer).toHaveCount(0);
    expect(await findDealer(adminApi, body.legalName)).toBeUndefined();
  });

  test('UI-11 AUTH-02: admin creates a dealership and it appears in the list', async ({ adminPage: page, adminApi }) => {
    const body = dealerBody();
    await page.goto('/admin');
    await page.getByRole('button', { name: 'New dealership' }).click();
    const drawer = page.getByRole('dialog', { name: 'New dealership' });

    await formField(drawer, 'Legal name').fill(body.legalName);
    await formField(drawer, 'Contact phone').fill(body.contactPhone);
    await formField(drawer, 'Contact email').fill(body.contactEmail);
    await formField(drawer, 'Contact address').fill(body.contactAddress);
    await formField(drawer, 'Dealer number').fill(body.dealerNumber);
    await formField(drawer, 'HST number').fill(body.hstNumber);
    await formField(drawer, 'Mailing address').fill(body.mailingAddress);

    const created = page.waitForResponse(
      (r) => /\/api\/v1\/admin\/dealers$/.test(r.url()) && r.request().method() === 'POST',
    );
    await drawer.getByRole('button', { name: 'Create' }).click();
    expect((await created).status()).toBe(201);
    await expect(drawer).toHaveCount(0);

    const row = await searchDealer(page, body.legalName);
    await expect(row).toHaveCount(1);
    await expect(await cellOf(page, row, 'Contact')).toHaveText(`${body.contactPhone} / ${body.contactEmail}`);
    await expect(await cellOf(page, row, 'Logins')).toHaveText('0');

    const saved = await findDealer(adminApi, body.legalName);
    expect(saved).toMatchObject({ ...body, hstNumber: body.hstNumber.replace(/\s/g, '') });
  });

  test('UI-11: admin edits a dealership contact and the change persists', async ({ adminPage: page, adminApi }) => {
    const dealer = await createDealer(adminApi);
    const next = dealerBody();
    await page.goto('/admin');

    let row = await searchDealer(page, dealer.legalName);
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: 'Edit' }).click();
    const drawer = page.getByRole('dialog', { name: 'Edit dealership' });

    // The form opens prefilled with the stored values.
    await expect(formField(drawer, 'Legal name')).toHaveValue(dealer.legalName);
    await expect(formField(drawer, 'Contact phone')).toHaveValue(dealer.contactPhone);
    await expect(formField(drawer, 'Contact email')).toHaveValue(dealer.contactEmail);
    await expect(formField(drawer, 'Contact address')).toHaveValue(dealer.contactAddress);

    // Clearing a required field is rejected.
    await formField(drawer, 'Contact phone').fill('');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByText('Check required fields')).toBeVisible();

    await formField(drawer, 'Contact phone').fill(next.contactPhone);
    await formField(drawer, 'Contact email').fill(next.contactEmail);
    await formField(drawer, 'Contact address').fill(next.contactAddress);
    const saved = page.waitForResponse(
      (r) => r.url().includes(`/api/v1/admin/dealers/${dealer.id}`) && r.request().method() === 'PATCH',
    );
    await drawer.getByRole('button', { name: 'Save' }).click();
    expect((await saved).status()).toBe(200);
    await expect(drawer).toHaveCount(0);
    await expect(await cellOf(page, row, 'Contact')).toHaveText(`${next.contactPhone} / ${next.contactEmail}`);

    // After a reload the list and the edit form show the new values.
    await page.reload();
    row = await searchDealer(page, dealer.legalName);
    await expect(row).toHaveCount(1);
    await expect(await cellOf(page, row, 'Contact')).toHaveText(`${next.contactPhone} / ${next.contactEmail}`);
    await row.getByRole('button', { name: 'Edit' }).click();
    const reopened = page.getByRole('dialog', { name: 'Edit dealership' });
    await expect(formField(reopened, 'Contact phone')).toHaveValue(next.contactPhone);
    await expect(formField(reopened, 'Contact email')).toHaveValue(next.contactEmail);
    await expect(formField(reopened, 'Contact address')).toHaveValue(next.contactAddress);

    const stored = await findDealer(adminApi, dealer.legalName);
    expect(stored).toMatchObject({
      legalName: dealer.legalName,
      contactPhone: next.contactPhone,
      contactEmail: next.contactEmail,
      contactAddress: next.contactAddress,
    });
  });

  test('ROLE / the Owner column marks the dealerships that still need their first owner', async ({
    adminPage: page, request, adminApi,
  }) => {
    const dealer = await createDealer(adminApi);
    await page.goto('/admin');

    // A brand-new dealership has nobody who could approve a join request, so its first owner is
    // bound from the Staff drawer.
    let row = await searchDealer(page, dealer.legalName);
    await expect(await cellOf(page, row, 'Owner')).toHaveText('No owner', { timeout: 30_000 });

    await bindOwner(request, adminApi, dealer.id);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    row = await searchDealer(page, dealer.legalName);
    await expect(await cellOf(page, row, 'Owner')).toHaveText('Owner set', { timeout: 30_000 });
  });

  test('UI-11: deleting a dealership needs its name typed, then it leaves the list', async ({
    adminPage: page, adminApi,
  }) => {
    const dealer = await createDealer(adminApi);
    await page.goto('/admin');
    const row = await searchDealer(page, dealer.legalName);
    await row.getByRole('button', { name: 'Delete' }).click();

    const dialog = page.locator('.dialog').filter({ hasText: `Delete dealership ${dealer.legalName}` });
    await expect(dialog).toBeVisible();
    const confirm = dialog.getByRole('button', { name: 'Delete dealership' });
    await expect(confirm).toBeDisabled();

    // A near miss is not enough; the exact legal name is.
    await dialog.getByLabel('Type the dealership name to confirm').fill(`${dealer.legalName}x`);
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Type the dealership name to confirm').fill(dealer.legalName);
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByText(`${dealer.legalName} was deleted.`)).toBeVisible();
    await searchDealer(page, dealer.legalName);
    await expect(page.getByText('No dealerships yet.')).toBeVisible({ timeout: 30_000 });
    expect(await findDealer(adminApi, dealer.legalName)).toBeUndefined();
  });
  test('DLR-01–DLR-06: admin creates a dealership with registration details, notes and a file, then edits them', async ({
    adminPage: page, adminApi,
  }) => {
    const body = dealerBody();
    await page.goto('/admin');
    await page.getByRole('button', { name: 'New dealership' }).click();
    const drawer = page.getByRole('dialog', { name: 'New dealership' });

    await formField(drawer, 'Legal name').fill(body.legalName);
    await formField(drawer, 'Contact phone').fill(body.contactPhone);
    await formField(drawer, 'Contact email').fill(body.contactEmail);
    await formField(drawer, 'Contact address').fill(body.contactAddress);
    await formField(drawer, 'Dealer number').fill(body.dealerNumber);
    await formField(drawer, 'HST number').fill(body.hstNumber);
    // The mailing address can copy the contact address.
    await drawer.getByRole('button', { name: 'Same as contact address' }).click();
    await expect(formField(drawer, 'Mailing address')).toHaveValue(body.contactAddress);
    await drawer.getByLabel('Number of staff').fill('14');
    await drawer.getByLabel('Notes').fill('Met the owner at the auto show.');

    // A file picked before the dealership exists is uploaded right after it is created.
    const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
    await drawer.locator('input[type=file][multiple]').setInputFiles({ name: 'registration.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(drawer.getByText('registration.pdf')).toBeVisible();

    const uploaded = page.waitForResponse((r) => /\/attachments$/.test(r.url()) && r.request().method() === 'POST');
    await drawer.getByRole('button', { name: 'Create' }).click();
    expect((await uploaded).status()).toBe(201);
    await expect(drawer).toHaveCount(0);

    const saved = await findDealer(adminApi, body.legalName);
    expect(saved).toMatchObject({
      dealerNumber: body.dealerNumber, hstNumber: body.hstNumber.replace(/\s/g, ''), mailingAddress: body.contactAddress,
      employeeCount: 14, adminNotes: 'Met the owner at the auto show.',
    });

    const row = await searchDealer(page, body.legalName);
    await expect(await cellOf(page, row, 'Dealer no.')).toHaveText(body.dealerNumber);
    await row.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit dealership' });
    await expect(formField(edit, 'Dealer number')).toHaveValue(body.dealerNumber);
    await expect(formField(edit, 'HST number')).toHaveValue(saved!.hstNumber!);
    await expect(edit.getByLabel('Number of staff')).toHaveValue('14');
    await expect(edit.getByLabel('Notes')).toHaveValue('Met the owner at the auto show.');

    // The stored file downloads under its own name and can be deleted.
    const file = edit.getByRole('list', { name: 'Attachments' }).getByRole('button', { name: 'registration.pdf' });
    await expect(file).toBeVisible();
    const download = page.waitForEvent('download');
    await file.click();
    expect((await download).suggestedFilename()).toBe('registration.pdf');
    await edit.getByRole('list', { name: 'Attachments' }).getByRole('button', { name: 'Delete' }).click();
    await expect(file).toHaveCount(0);

    // A stored registration field cannot be cleared.
    await formField(edit, 'Dealer number').fill('');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit.getByText('Check required fields: Dealer number is empty.')).toBeVisible();
  });

  test('DLR-07: the dealership search finds a dealership by its phone number', async ({ adminPage: page, adminApi }) => {
    const dealer = await createDealer(adminApi);
    const digits = dealer.contactPhone.replace(/\D/g, '');
    await page.goto('/admin');
    await expect(page.getByPlaceholder('Dealership name or phone')).toBeVisible();
    for (const q of [digits, dealer.contactPhone]) {
      await page.getByPlaceholder('Dealership name or phone').fill(q);
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(page.getByRole('row').filter({ has: page.getByRole('cell', { name: dealer.legalName, exact: true }) }),
        q).toHaveCount(1);
    }
  });
});
