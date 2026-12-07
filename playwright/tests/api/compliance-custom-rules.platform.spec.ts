import { test, expect } from '../../support/fixtures';
import { Api, aiAvailable, expectError, expectStatus, ruleIds, uniqueSuffix } from '../../support/api';
import { env } from '../../support/env';

// Rules the platform admin adds (AD-18, requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md).
// Rules are platform-wide and every change makes earlier checks stale, so this file runs in the
// `platform` project after the parallel specs. Each rule uses a phrase unique to the test and is
// deleted at the end.

type Rule = {
  ruleId: string; enabled: boolean; severity: string; message: string; custom: boolean;
  name: string | null; matchType: string | null; phrases: string[] | null; adKind: string | null;
};

const RULES = '/api/v1/admin/compliance-rules';

function ruleBody(overrides: Record<string, unknown> = {}) {
  return {
    name: `E2E rule ${uniqueSuffix()}`, matchType: 'MUST_NOT_CONTAIN', phrases: [`forbidden-${uniqueSuffix()}`],
    adKind: null, severity: 'BLOCK', message: 'Remove the forbidden phrase.', enabled: true, ...overrides,
  };
}

async function createRule(adminApi: Api, overrides: Record<string, unknown> = {}) {
  const res = await adminApi.post(`${RULES}/custom`, ruleBody(overrides));
  await expectStatus(res, 201);
  return (await res.json()) as Rule;
}

const idOf = (rule: Rule) => rule.ruleId.replace('CUSTOM_', '');

async function adWith(staffApi: Api, body: string, adKind: 'CASH' | 'FINANCE' | 'LEASE' = 'CASH') {
  const vehicle = await staffApi.createVehicle();
  return staffApi.saveListing(vehicle.id, { title: `Used ${vehicle.make}`, body, adKind, medium: 'ONLINE' });
}

// A cash ad that passes every built-in rule (the same text publishAd uses), plus extra text.
async function compliantAd(staffApi: Api, extra: string) {
  const v = await staffApi.createVehicle({ modelYear: 2020, conditionCode: 'AS_IS' });
  const d = env.dealerA;
  return staffApi.saveListing(v.id, {
    title: `Used ${v.modelYear} ${v.make} ${v.model}`,
    body: `Used ${v.modelYear} ${v.make} ${v.model}, sold as-is. Price $16,995 plus HST and licensing. `
      + 'Not used as a taxi, police vehicle, or daily rental. No extended warranty offered. '
      + `${d.legalName}, ${d.contactPhone}, ${d.contactEmail}, ${d.contactAddress}. ${extra}`,
    adKind: 'CASH',
    medium: 'ONLINE',
  });
}

test.describe('Admin-defined ad compliance rules', () => {
  test('AD-18: the admin adds a rule; it is listed with the built-in rules and audited', async ({ adminApi }) => {
    const body = ruleBody({ phrases: ['  guaranteed approval ', 'Guaranteed Approval', '', 'no credit check'] });
    const rule = await createRule(adminApi, body);
    try {
      expect(rule).toMatchObject({
        custom: true, name: body.name, matchType: 'MUST_NOT_CONTAIN', severity: 'BLOCK', enabled: true,
        // Trimmed, blank lines dropped, case-insensitive duplicates merged.
        phrases: ['guaranteed approval', 'no credit check'],
      });
      expect(rule.ruleId).toMatch(/^CUSTOM_\d+$/);
      // No ad type means every ad; the API omits the null field.
      expect(rule).not.toHaveProperty('adKind');

      const list = (await (await adminApi.get(RULES)).json()) as Rule[];
      expect(list.some((r) => r.ruleId === 'PRICE_MISSING' && r.custom === false)).toBe(true);
      expect(list.find((r) => r.ruleId === rule.ruleId)).toMatchObject({ custom: true, name: body.name });

      const audit = await adminApi.get('/api/v1/admin/audit', { entityType: 'CUSTOM_RULE', entityId: Number(idOf(rule)), size: 10 });
      const rows = ((await audit.json()) as { items: { action: string; fieldSummary: Record<string, unknown> }[] }).items;
      expect(rows.find((r) => r.action === 'CREATE')?.fieldSummary).toMatchObject({ name: body.name, severity: 'BLOCK' });
    } finally {
      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
    }
  });

  test('AD-18: the create and delete audit rows carry the rule summary', async ({ adminApi }) => {
    const body = ruleBody({ phrases: ['first phrase', 'second phrase'] });
    const rule = await createRule(adminApi, body);
    await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);

    const audit = await adminApi.get('/api/v1/admin/audit', { entityType: 'CUSTOM_RULE', entityId: Number(idOf(rule)), size: 10 });
    const rows = ((await audit.json()) as { items: { action: string; fieldSummary: Record<string, unknown> }[] }).items;
    // Phrases are joined with "|", and a rule for every ad type is recorded as ALL.
    expect(rows.find((r) => r.action === 'CREATE')?.fieldSummary).toMatchObject({
      name: body.name, matchType: 'MUST_NOT_CONTAIN', phrases: 'first phrase|second phrase', adKind: 'ALL', enabled: true,
    });
    expect(rows.find((r) => r.action === 'DELETE')?.fieldSummary).toMatchObject({
      ruleId: rule.ruleId, name: body.name, deleted: true,
    });
  });

  test('AD-18: a MUST_NOT_CONTAIN rule blocks an ad that uses the phrase, ignoring case', async ({ adminApi, staffApi }) => {
    const phrase = `Zero-Down-${uniqueSuffix()}`;
    const rule = await createRule(adminApi, { phrases: [phrase], message: 'Do not promise zero down.' });
    try {
      const listing = await adWith(staffApi, `Great car, ${phrase.toUpperCase()} today.`);
      const { httpStatus, check } = await staffApi.runCheck(listing);
      expect(httpStatus).toBe(200);
      expect(ruleIds(check, 'BLOCK')).toContain(rule.ruleId);
      expect(check.ruleFindings.find((f) => f.ruleId === rule.ruleId)?.message).toBe('Do not promise zero down.');
      expect(check.recommendation).toBe('BLOCKED');
    } finally {
      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
    }
  });

  test('AD-18: a BLOCK custom rule alone stops Ready and Export of an otherwise compliant ad', async ({ adminApi, staffApi }) => {
    const phrase = `guaranteed approval ${uniqueSuffix()}`;
    const rule = await createRule(adminApi, { phrases: [phrase], adKind: 'CASH', message: 'Remove this phrase.' });
    try {
      const listing = await compliantAd(staffApi, `Ask about ${phrase}.`);
      const { httpStatus, check } = await staffApi.runCheck(listing);
      expect(httpStatus).toBe(200);
      // The custom rule is the only BLOCK finding, so it alone blocks the ad and the AI is skipped.
      expect(ruleIds(check, 'BLOCK')).toEqual([rule.ruleId]);
      expect(check.recommendation).toBe('BLOCKED');
      const fresh = await staffApi.getListing(listing.vehicleId);
      await expectError(await staffApi.post(`/api/v1/listings/${fresh.id}/ready`, { version: fresh.version }), 409, 'NOT_PASSED');
      await expectError(await staffApi.post(`/api/v1/listings/${fresh.id}/exports`, { version: fresh.version }), 409, 'NOT_PASSED');
    } finally {
      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
    }
  });

  test('AD-18: a REVIEW custom rule warns but lets a compliant ad pass and go Ready', async ({ request, adminApi, staffApi }) => {
    test.skip(!(await aiAvailable(request)), 'AI service is not UP');
    const phrase = `review-phrase-${uniqueSuffix()}`;
    const rule = await createRule(adminApi, { phrases: [phrase], adKind: 'CASH', severity: 'REVIEW', message: 'Check this phrase.' });
    try {
      const listing = await compliantAd(staffApi, `Note: ${phrase}.`);
      const { httpStatus, check } = await staffApi.runCheck(listing);
      test.skip(httpStatus === 502, 'AI provider unavailable during the check');
      expect(ruleIds(check, 'REVIEW')).toContain(rule.ruleId);
      expect(check.ruleFindings.find((f) => f.ruleId === rule.ruleId)?.message).toBe('Check this phrase.');
      expect(check.checkStatus, JSON.stringify(check)).toBe('PASSED');
      const fresh = await staffApi.getListing(listing.vehicleId);
      await expectStatus(await staffApi.post(`/api/v1/listings/${fresh.id}/ready`, { version: fresh.version }), 200);
    } finally {
      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
    }
  });

  test('AD-18: a MUST_CONTAIN rule fails only ads of its type that lack every phrase', async ({ adminApi, staffApi }) => {
    const phrase = `lease-disclosure-${uniqueSuffix()}`;
    const rule = await createRule(adminApi, {
      matchType: 'MUST_CONTAIN', phrases: [phrase, `${phrase}-alt`], adKind: 'LEASE', message: 'State the lease disclosure.',
    });
    try {
      const missing = await adWith(staffApi, 'Lease this car today.', 'LEASE');
      expect(ruleIds((await staffApi.runCheck(missing)).check, 'BLOCK')).toContain(rule.ruleId);

      const present = await adWith(staffApi, `Lease this car today. ${phrase}-ALT applies.`, 'LEASE');
      expect(ruleIds((await staffApi.runCheck(present)).check)).not.toContain(rule.ruleId);

      // A cash ad is outside the rule's ad type. A built-in rule may still block it, which keeps
      // the AI out of this test.
      const cash = await adWith(staffApi, 'Cash price on request.', 'CASH');
      expect(ruleIds((await staffApi.runCheck(cash)).check)).not.toContain(rule.ruleId);
    } finally {
      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
    }
  });

  test('AD-18: disabling, editing or deleting a rule makes earlier checks out of date', async ({ adminApi, staffApi }) => {
    const phrase = `stale-${uniqueSuffix()}`;
    const rule = await createRule(adminApi, { phrases: [phrase] });
    let deleted = false;
    try {
      const listing = await adWith(staffApi, `Ad with ${phrase}.`);
      expect(ruleIds((await staffApi.runCheck(listing)).check)).toContain(rule.ruleId);
      expect((await staffApi.getListing(listing.vehicleId)).checkStatus).toBe('BLOCKED');

      // Disabled: the earlier check no longer matches the rule set, so the ad needs a new check.
      const off = await adminApi.put(`${RULES}/custom/${idOf(rule)}`, ruleBody({ ...rule, enabled: false, phrases: [phrase] }));
      await expectStatus(off, 200);
      expect(((await off.json()) as Rule).enabled).toBe(false);
      let fresh = await staffApi.getListing(listing.vehicleId);
      expect(fresh.checkStatus).toBe('NEEDS_AI');
      // The ad has no price, so a built-in rule still blocks it and the AI is not called.
      expect(ruleIds((await staffApi.runCheck(fresh)).check)).not.toContain(rule.ruleId);

      // Re-enabled as REVIEW with a new message.
      const review = await adminApi.put(`${RULES}/custom/${idOf(rule)}`,
        ruleBody({ ...rule, enabled: true, phrases: [phrase], severity: 'REVIEW', message: 'Check this phrase.' }));
      await expectStatus(review, 200);
      expect(await review.json()).toMatchObject({ severity: 'REVIEW', message: 'Check this phrase.' });

      await expectStatus(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 204);
      deleted = true;
      expect(((await (await adminApi.get(RULES)).json()) as Rule[]).some((r) => r.ruleId === rule.ruleId)).toBe(false);
      fresh = await staffApi.getListing(listing.vehicleId);
      expect(fresh.checkStatus).toBe('NEEDS_AI');
      await expectError(await adminApi.delete(`${RULES}/custom/${idOf(rule)}`), 404, 'NOT_FOUND');
    } finally {
      if (!deleted) await adminApi.delete(`${RULES}/custom/${idOf(rule)}`);
    }
  });

  test('AD-18: invalid rules are rejected field by field and nothing is saved', async ({ adminApi }) => {
    const before = ((await (await adminApi.get(RULES)).json()) as Rule[]).length;
    const cases: [Record<string, unknown>, string][] = [
      [{ name: '  ' }, 'name'],
      [{ name: 'x'.repeat(121) }, 'name'],
      [{ matchType: 'STARTS_WITH' }, 'matchType'],
      [{ phrases: [] }, 'phrases'],
      [{ phrases: ['   '] }, 'phrases'],
      [{ phrases: ['x'.repeat(101)] }, 'phrases'],
      [{ phrases: Array.from({ length: 21 }, (_, i) => `p${i}`) }, 'phrases'],
      [{ adKind: 'BARTER' }, 'adKind'],
      [{ severity: 'WARN' }, 'severity'],
      [{ message: '' }, 'message'],
      [{ message: 'x'.repeat(501) }, 'message'],
    ];
    for (const [overrides, field] of cases) {
      const res = await adminApi.post(`${RULES}/custom`, ruleBody(overrides));
      const text = await res.text();
      expect(res.status(), `${JSON.stringify(overrides).slice(0, 60)} → ${text}`).toBe(400);
      expect(Object.keys(JSON.parse(text).fieldErrors ?? {})).toContain(field);
    }
    expect(((await (await adminApi.get(RULES)).json()) as Rule[]).length).toBe(before);
  });

  test('AD-18: built-in rules cannot be deleted, and dealer users cannot manage rules', async ({ adminApi, staffApi }) => {
    await expectError(await adminApi.delete(`${RULES}/custom/999999999`), 404, 'NOT_FOUND');
    await expectError(await adminApi.put(`${RULES}/CUSTOM_1`, { enabled: true, severity: 'BLOCK', message: 'x' }), 404, 'NOT_FOUND');
    await expectError(await staffApi.get(RULES), 403, 'FORBIDDEN');
    await expectError(await staffApi.post(`${RULES}/custom`, ruleBody()), 403, 'FORBIDDEN');
  });
  test('AD-18: a malformed custom rule id answers in the error envelope', async ({ adminApi }) => {
    for (const res of [
      await adminApi.put(`${RULES}/custom/abc`, ruleBody()),
      await adminApi.delete(`${RULES}/custom/abc`),
    ]) {
      const text = await res.text();
      expect([400, 404], text).toContain(res.status());
      expect(JSON.parse(text).code, text).toMatch(/^(VALIDATION|NOT_FOUND)$/);
    }
  });

  test('AD-18: phrases with symbols match literally and ad type is case-insensitive', async ({ adminApi, staffApi }) => {
    const phrase = `$0 down (${uniqueSuffix()})*`;
    const rule = await createRule(adminApi, { phrases: [phrase], adKind: 'cash' });
    try {
      expect(rule.adKind).toBe('CASH');
      const hit = await adWith(staffApi, `Drive away with ${phrase} today.`);
      expect(ruleIds((await staffApi.runCheck(hit)).check)).toContain(rule.ruleId);
      const miss = await adWith(staffApi, 'Drive away with 0 down today.');
      expect(ruleIds((await staffApi.runCheck(miss)).check)).not.toContain(rule.ruleId);
    } finally {
      await adminApi.delete(`${RULES}/custom/${idOf(rule)}`);
    }
  });
});
