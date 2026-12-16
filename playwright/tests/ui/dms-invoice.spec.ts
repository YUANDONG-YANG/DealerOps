import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { apiLogin, expectStatus, today, type Api, type Customer, type Vehicle } from '../../support/api';
import { env } from '../../support/env';

// DMS-30 (requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md and
// the client's invoice template): a sold vehicle's printable invoice at /dms/{id}/invoice with the
// company block, Bill to, invoice number and dates, the vehicle and office fee lines, the totals and
// a tax summary. A sales member's copy has no Payment or Balance due (decision 8, PAY-05).

test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

async function signInAs(page: Page, request: APIRequestContext, account: { username: string; password: string }) {
  const login = await apiLogin(request, account.username, account.password);
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [TOKEN_KEY, login.accessToken] as const);
}

/**
 * Sells a vehicle for 20,000 + 499.99 in fees − 500 discount: HST 2,600.00, total 22,599.99. The
 * fee is a named line the dealer added (DMS-33), so it prints under its own name.
 */
async function soldWithFeeAndDiscount(api: Api, buyer: Customer) {
  const v = await api.createVehicle({ mileageKm: 45678, exteriorColor: 'Silver', bodyType: 'SEDAN', fuelType: 'GASOLINE' });
  const res = await api.post(`/api/v1/vehicles/${v.id}/sell`, {
    soldOn: today(), soldPrice: 20000, version: v.version, buyerCustomerId: buyer.id, titleStatus: 'CLEAN',
    fees: [{ name: 'Office fee', amount: 499.99 }], discount: 500,
  });
  await expectStatus(res, 200);
  return (await res.json()) as Vehicle & { stockNumber: string | null };
}

function totalsRow(invoice: Locator, label: string) {
  return invoice.getByRole('table', { name: 'Invoice totals' }).getByRole('row', { name: new RegExp(`^${label}\\b`) });
}

test('DMS-30 / INVOICE-07: the owner opens the invoice from the drawer, laid out like the template', async ({
  staffPage: page, staffApi,
}) => {
  const buyer = await staffApi.createCustomer();
  const v = await soldWithFeeAndDiscount(staffApi, buyer);
  const paid = await staffApi.post(`/api/v1/vehicles/${v.id}/payments`, { amount: 1000, method: 'CASH', paidOn: today() });
  await expectStatus(paid, 201);
  const me = await (await staffApi.get('/api/v1/me')).json();

  await page.goto(`/dms?vehicleId=${v.id}`);
  const drawer = page.getByRole('dialog', { name: 'Edit vehicle' });
  await drawer.getByRole('link', { name: 'Open printable invoice' }).click(LOAD);
  await expect(page).toHaveURL(new RegExp(`/dms/${v.id}/invoice$`));

  const invoice = page.getByRole('article', { name: 'Invoice' });
  await expect(invoice.getByRole('heading', { name: 'INVOICE' })).toBeVisible(LOAD);
  await expect(invoice).toContainText(me.dealerLegalName);
  if (me.dealerHstNumber) await expect(invoice).toContainText(`GST/HST Registration No. ${me.dealerHstNumber}`);

  const billTo = invoice.getByRole('group', { name: 'Bill to' });
  await expect(billTo).toContainText(buyer.name);
  await expect(billTo).toContainText(buyer.homeAddress);
  await expect(billTo).toContainText(buyer.phone);

  const day = today().replace(/-/g, '');
  const details = invoice.getByRole('table', { name: 'Invoice details' });
  await expect(details.getByRole('row', { name: /^INVOICE #/ })).toContainText(`INV-${day}-${v.id}`);
  await expect(details.getByRole('row', { name: /^DATE / })).toContainText(today());
  await expect(details.getByRole('row', { name: /^DUE DATE/ })).toContainText(today());
  await expect(details.getByRole('row', { name: /^TERMS/ })).toContainText('Due on receipt');

  const lines = invoice.getByRole('table', { name: 'Invoice lines' });
  for (const header of ['DATE', 'DESCRIPTION', 'TAX', 'QTY', 'RATE', 'AMOUNT']) {
    await expect(lines.getByRole('columnheader', { name: header, exact: true })).toBeVisible();
  }
  const vehicleLine = lines.getByRole('row').filter({ hasText: `VIN ${v.vin}` });
  await expect(vehicleLine).toContainText(`${v.modelYear} ${v.make} ${v.model}`);
  await expect(vehicleLine).toContainText('Silver');
  await expect(vehicleLine).toContainText('Sedan · Gasoline');
  await expect(vehicleLine).toContainText('Odometer 45,678 km');
  if (v.stockNumber) await expect(vehicleLine).toContainText(`Stock No. ${v.stockNumber}`);
  await expect(vehicleLine).toContainText('$20,000.00');
  // The line prints under the name the dealer gave it, not a fixed "Office Fee" label (DMS-33).
  await expect(lines.getByRole('row').filter({ hasText: 'Office fee' })).toContainText('$499.99');

  await expect(totalsRow(invoice, 'SUBTOTAL')).toContainText('$20,499.99');
  await expect(totalsRow(invoice, 'DISCOUNT')).toContainText('$500.00');
  await expect(totalsRow(invoice, 'HST')).toContainText('$2,600.00');
  await expect(totalsRow(invoice, 'TOTAL')).toContainText('$22,599.99');
  await expect(totalsRow(invoice, 'PAYMENT')).toContainText('$1,000.00');
  await expect(totalsRow(invoice, 'BALANCE DUE')).toContainText('$21,599.99');

  const tax = invoice.getByRole('table', { name: 'Tax summary' });
  // The rate column names the tax and the rate the sale charged (DMS-32).
  await expect(tax.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('HST 13%');
  await expect(tax.getByRole('row').nth(1)).toContainText('$2,600.00');
  await expect(tax.getByRole('row').nth(1)).toContainText('$19,999.99');

  await expect(page.getByRole('button', { name: 'Print' })).toBeEnabled();
  await page.getByRole('link', { name: 'Back to vehicle' }).click();
  await expect(page).toHaveURL(/\/dms(\?|$)/);
});

test('DMS-30 / INVOICE-08: a sales member\'s invoice has no Payment or Balance due', async ({ page, request, staffApi }) => {
  const buyer = await staffApi.createCustomer();
  const v = await soldWithFeeAndDiscount(staffApi, buyer);
  await signInAs(page, request, env.staff2);
  await page.goto(`/dms/${v.id}/invoice`);

  const invoice = page.getByRole('article', { name: 'Invoice' });
  await expect(totalsRow(invoice, 'TOTAL')).toContainText('$22,599.99', LOAD);
  await expect(totalsRow(invoice, 'HST')).toContainText('$2,600.00');
  await expect(invoice.getByText('PAYMENT', { exact: true })).toHaveCount(0);
  await expect(invoice.getByText('BALANCE DUE', { exact: true })).toHaveCount(0);
});

test('DMS-30 / INVOICE-09: an Other buyer is billed by the typed name', async ({ staffPage: page, staffApi }) => {
  const created = await staffApi.createVehicle();
  const res = await staffApi.post(`/api/v1/vehicles/${created.id}/sell`, { titleStatus: 'CLEAN',
    soldOn: today(), soldPrice: 10000, version: created.version, buyerName: 'Typed Invoice Buyer',
  });
  await expectStatus(res, 200);
  await page.goto(`/dms/${created.id}/invoice`);
  const invoice = page.getByRole('article', { name: 'Invoice' });
  await expect(invoice.getByRole('group', { name: 'Bill to' })).toContainText('Typed Invoice Buyer', LOAD);
  // No fee or discount: the office fee line and discount show $0.00, HST is 13% of the price.
  await expect(totalsRow(invoice, 'DISCOUNT')).toContainText('$0.00');
  await expect(totalsRow(invoice, 'HST')).toContainText('$1,300.00');
  await expect(totalsRow(invoice, 'TOTAL')).toContainText('$11,300.00');
});

test('DMS-32 / TAX-07: GST and the provincial tax print as lines of their own', async ({ staffPage: page, staffApi }) => {
  const created = await staffApi.createVehicle();
  const res = await staffApi.post(`/api/v1/vehicles/${created.id}/sell`, { titleStatus: 'CLEAN',
    soldOn: today(), soldPrice: 20000, version: created.version, buyerName: 'Quebec Buyer', hstRate: 0.14975,
  });
  await expectStatus(res, 200);
  await page.goto(`/dms/${created.id}/invoice`);
  const invoice = page.getByRole('article', { name: 'Invoice' });

  // 20,000 × 5% = 1,000.00 GST and 20,000 × 9.975% = 1,995.00 QST.
  await expect(totalsRow(invoice, 'GST')).toContainText('$1,000.00', LOAD);
  await expect(totalsRow(invoice, 'QST')).toContainText('$1,995.00');
  await expect(totalsRow(invoice, 'HST')).toHaveCount(0);
  await expect(totalsRow(invoice, 'TOTAL')).toContainText('$22,995.00');
  const vehicleLine = invoice.getByRole('table', { name: 'Invoice lines' }).getByRole('row').filter({ hasText: `VIN ${created.vin}` });
  await expect(vehicleLine).toContainText('GST + QST');

  const tax = invoice.getByRole('table', { name: 'Tax summary' });
  await expect(tax.getByRole('row').nth(1)).toContainText('GST 5%');
  await expect(tax.getByRole('row').nth(1)).toContainText('$1,000.00');
  await expect(tax.getByRole('row').nth(2)).toContainText('QST 9.975%');
  await expect(tax.getByRole('row').nth(2)).toContainText('$1,995.00');
});
