import { test, expect } from '../../support/fixtures';
import { expectStatus, uniqueSuffix } from '../../support/api';

// The admin's "Add rule" editor (AD-18). Rules are platform-wide, so this runs in the `platform`
// project after the parallel specs, and the rule it adds is deleted through the UI.

test.describe('Admin ad rules', () => {
  test('AD-18: the admin adds, edits and deletes a custom rule from the Ad rules tab', async ({ adminPage: page, adminApi }) => {
    const name = `E2E UI rule ${uniqueSuffix()}`;
    const phrase = `ui-phrase-${uniqueSuffix()}`;
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Ad rules' }).click();
    await expect(page.getByRole('heading', { name: 'Ad compliance rules' })).toBeVisible();

    // Required fields are checked by the server and named in the form.
    await page.getByRole('button', { name: 'Add rule' }).click();
    const drawer = page.getByRole('dialog', { name: 'Add rule' });
    await drawer.getByRole('button', { name: 'Add rule' }).click();
    await expect(drawer.getByText(/Name: Must not be blank\./)).toBeVisible();
    await expect(drawer.getByText(/Phrases: Enter at least one phrase\./)).toBeVisible();

    await drawer.getByLabel('Name').fill(name);
    await drawer.getByLabel('Match').selectOption('MUST_NOT_CONTAIN');
    await drawer.getByLabel('Phrases (one per line)').fill(`${phrase}\n${phrase}-two`);
    await drawer.getByLabel('Ad type').selectOption('FINANCE');
    await drawer.getByLabel('Severity').selectOption('BLOCK');
    await drawer.getByLabel('Message').fill('Remove the banned phrase.');
    const created = page.waitForResponse((r) => r.url().endsWith('/compliance-rules/custom') && r.request().method() === 'POST');
    await drawer.getByRole('button', { name: 'Add rule' }).click();
    expect((await created).status()).toBe(201);
    await expect(drawer).toHaveCount(0);
    await expect(page.getByText(/Rule added\. Existing ad checks are stale/)).toBeVisible();

    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('Custom');
    await expect(row).toContainText(`Must not contain: ${phrase}, ${phrase}-two · Finance ads`);

    // Edit changes the phrases and severity.
    await row.getByRole('button', { name: 'Edit' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit rule' });
    await expect(edit.getByLabel('Name')).toHaveValue(name);
    await edit.getByLabel('Phrases (one per line)').fill(phrase);
    await edit.getByLabel('Severity').selectOption('REVIEW');
    await edit.getByRole('button', { name: 'Save' }).click();
    await expect(edit).toHaveCount(0);
    await expect(row).toContainText(`Must not contain: ${phrase} · Finance ads`);
    const stored = ((await (await adminApi.get('/api/v1/admin/compliance-rules')).json()) as
      { name: string | null; severity: string; phrases: string[] | null }[]).find((r) => r.name === name);
    expect(stored).toMatchObject({ severity: 'REVIEW', phrases: [phrase] });

    // Built-in rules offer no Delete; custom rules are deleted after a confirmation.
    await expect(page.getByRole('row').filter({ hasText: 'PRICE_MISSING' }).getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await row.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.locator('.dialog').filter({ hasText: `Delete the rule "${name}"` });
    await confirm.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(/Rule deleted\./)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
    await expectStatus(await adminApi.get('/api/v1/admin/compliance-rules'), 200);
  });
});
