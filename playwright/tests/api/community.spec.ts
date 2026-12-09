import type { APIResponse } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { Api, aiAvailable, bindOwner, createDealership, expectError, expectStatus, uniqueSuffix } from '../../support/api';
import { env } from '../../support/env';

// Dealer community (requirements/iteration-3/CR-Community-and-Social-Share-2026-12-02.md,
// COMM-01..COMM-12). Every bound dealer user of every dealership and the platform admin read the
// shared channels; only the admin creates channels; only dealership members post; the author or the
// admin (moderator) deletes a message. Each case creates its own uniquely named channel so runs
// repeat cleanly against the same database.

type Channel = { id: number; name: string; description: string | null; topics: string[] };
type Message = {
  id: number; channelId: number; parentId: number | null; replyToId: number | null; replyToName: string | null;
  topic: string | null; authorUsername: string; authorDisplayName: string; dealerId: number;
  dealerName: string; dealerRole: string; dealerHasLogo: boolean; body: string; createdAt: string; mine: boolean;
};
type AuditRow = {
  entityType: string; entityId: number; action: string; actorUsername: string; dealerId: number | null;
  fieldSummary: Record<string, unknown> | null; previous: Record<string, unknown> | null;
};

const BASE = '/api/v1/community';
const STARTER_CHANNELS = ['General', 'Market talk', 'Tips and tools'];
const MARKET_TOPICS = ['Auction', 'Wholesale', 'Retail trend'];
const TIPS_TOPICS = ['Reconditioning', 'Photography', 'Advertising', 'Sales tool'];
const TOPIC_REQUIRED = 'Choose a topic.';
const TOPIC_UNKNOWN = "Choose one of this channel's topics.";
// A 1x1 PNG, accepted by the dealership profile's logo rule.
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A fresh channel created by the platform admin. */
async function createChannel(adminApi: Api, description: string | null = 'E2E community channel') {
  const res = await adminApi.post(`${BASE}/channels`, { name: `E2E Channel ${uniqueSuffix()}`, description });
  await expectStatus(res, 201);
  return (await res.json()) as Channel;
}

async function post(api: Api, channelId: number, body: string) {
  const res = await api.post(`${BASE}/channels/${channelId}/messages`, { body });
  await expectStatus(res, 201);
  return (await res.json()) as Message;
}

async function messages(api: Api, channelId: number, afterId?: number) {
  const res = await api.get(`${BASE}/channels/${channelId}/messages`, afterId == null ? undefined : { afterId });
  await expectStatus(res, 200);
  return (await res.json()) as Message[];
}

/** 400 VALIDATION carrying the exact message on one field. */
async function expectFieldError(res: APIResponse, field: string, message: string) {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text}`).toBe(400);
  const error = JSON.parse(text);
  expect(error.code, text).toBe('VALIDATION');
  expect(error.fieldErrors?.[field], text).toBe(message);
}

/** 403 FORBIDDEN carrying the exact message. */
async function expectDenied(res: APIResponse, message: string) {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text}`).toBe(403);
  expect(JSON.parse(text)).toMatchObject({ code: 'FORBIDDEN', message });
}

async function auditRows(adminApi: Api, entityType: string, entityId: number) {
  const res = await adminApi.get('/api/v1/admin/audit', { entityType, entityId, size: 50 });
  await expectStatus(res, 200);
  return ((await res.json()) as { items: AuditRow[] }).items;
}

async function registerUnbound(request: Parameters<typeof Api.as>[0]) {
  const id = uniqueSuffix();
  const account = {
    username: `e2e.unbound.${id}`, displayName: `E2E Unbound ${id}`, email: `e2e.unbound.${id}@example.com`,
    password: 'e2e-unbound-pass-1',
  };
  await expectStatus(await request.post(`${env.gatewayUrl}/api/v1/auth/register`, { data: account }), 201);
  return Api.as(request, account.username, account.password);
}

test('COMM-01: every dealership tier and the admin list the channels; unbound and anonymous callers are refused', async ({
  request, adminApi, staffApi, staff2Api, rivalApi,
}) => {
  const managerApi = await Api.as(request, env.manager.username, env.manager.password);
  for (const [who, api] of [['owner A', staffApi], ['manager A', managerApi], ['sales A', staff2Api],
    ['owner B', rivalApi], ['admin', adminApi]] as const) {
    const res = await api.get(`${BASE}/channels`);
    await expectStatus(res, 200);
    const channels = (await res.json()) as Channel[];
    expect(channels.map((c) => c.name), who).toEqual(expect.arrayContaining(STARTER_CHANNELS));
    const ids = channels.map((c) => c.id);
    expect(ids, `${who}: ordered by id`).toEqual([...ids].sort((a, b) => a - b));
  }

  const unbound = await registerUnbound(request);
  await expectError(await unbound.get(`${BASE}/channels`), 403, 'FORBIDDEN');

  const anonymous = await request.get(`${env.gatewayUrl}${BASE}/channels`);
  expect(anonymous.status()).toBe(401);
});

test('COMM-02: only the admin creates a channel; names are trimmed, unique ignoring case and length-checked', async ({
  adminApi, staffApi,
}) => {
  const name = `E2E Channel ${uniqueSuffix()}`;
  const created = await adminApi.post(`${BASE}/channels`, { name: `  ${name}  `, description: '   ' });
  await expectStatus(created, 201);
  const channel = (await created.json()) as Channel;
  expect(channel).toMatchObject({ name, description: null });
  expect(channel.id).toBeGreaterThan(0);

  const listed = (await (await staffApi.get(`${BASE}/channels`)).json()) as Channel[];
  expect(listed.find((c) => c.id === channel.id)).toMatchObject({ name, description: null });

  await expectError(await staffApi.post(`${BASE}/channels`, { name: `E2E Dealer Channel ${uniqueSuffix()}` }),
    403, 'FORBIDDEN');

  await expectFieldError(await adminApi.post(`${BASE}/channels`, { name: name.toUpperCase() }),
    'name', 'A channel with this name already exists.');
  await expectFieldError(await adminApi.post(`${BASE}/channels`, { name: '   ' }), 'name', 'Name is required.');
  await expectFieldError(await adminApi.post(`${BASE}/channels`, { name: 'N'.repeat(61) }),
    'name', 'At most 60 characters.');
  await expectFieldError(
    await adminApi.post(`${BASE}/channels`, { name: `E2E Channel ${uniqueSuffix()}`, description: 'D'.repeat(201) }),
    'description', 'At most 200 characters.');

  // The boundary values are accepted.
  const longName = `E2E ${uniqueSuffix()} `.padEnd(60, 'x');
  const boundary = await adminApi.post(`${BASE}/channels`, { name: longName, description: 'D'.repeat(200) });
  await expectStatus(boundary, 201);
  expect(((await boundary.json()) as Channel).description).toHaveLength(200);
});

test('COMM-03 / COMM-09: a message is shared across dealerships with its author snapshot and no business data', async ({
  adminApi, staff2Api, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const text = `Tip from sales ${uniqueSuffix()}`;
  const posted = await post(staff2Api, channel.id, text);
  expect(posted).toMatchObject({
    channelId: channel.id, authorUsername: env.sales.username, authorDisplayName: env.sales.displayName,
    dealerName: env.dealerA.legalName, dealerRole: 'SALES', body: text, mine: true,
  });

  const seenByB = (await messages(rivalApi, channel.id)).find((m) => m.id === posted.id);
  expect(seenByB, 'dealership B reads dealership A\'s message').toMatchObject({
    authorUsername: env.sales.username, authorDisplayName: env.sales.displayName,
    dealerName: env.dealerA.legalName, dealerRole: 'SALES', body: text, mine: false,
  });
  const seenByA = (await messages(staff2Api, channel.id)).find((m) => m.id === posted.id);
  expect(seenByA?.mine).toBe(true);

  // The community never carries vehicle or customer records (COMM-09).
  const keys = Object.keys(seenByB as Message).sort();
  expect(keys).toEqual(['authorDisplayName', 'authorUsername', 'body', 'channelId', 'createdAt', 'dealerId',
    'dealerHasLogo', 'dealerName', 'dealerRole', 'id', 'mine', 'parentId', 'replyToId', 'replyToName', 'topic'].sort());
  expect(seenByB?.parentId).toBeNull();
  // A channel the admin creates is free text, so its messages have no topic (COMM-10).
  expect(seenByB?.topic).toBeNull();
});

test('COMM-03: a message carries its dealership\'s current logo flag, served by the public logo route', async ({
  request, adminApi, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const dealer = await createDealership(adminApi, 'E2E Community Logo');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const logoRoute = `${env.gatewayUrl}/api/v1/public/dealers/${dealer.id}/logo`;

  const posted = await post(owner.api, channel.id, `Logo check ${uniqueSuffix()}`);
  expect(posted.dealerHasLogo, 'no logo yet').toBe(false);
  expect((await request.get(logoRoute)).status()).toBe(404);

  // The owner adds a logo; the flag is resolved on read, so the earlier message shows it too.
  const profile = (await (await owner.api.get('/api/v1/dealer/profile')).json()) as Record<string, unknown>;
  await expectStatus(await owner.api.patch('/api/v1/dealer/profile', {
    version: profile.version, legalName: profile.legalName, contactPhone: profile.contactPhone,
    contactEmail: profile.contactEmail, contactAddress: profile.contactAddress, logoDataUrl: LOGO,
  }), 200);
  const seen = (await messages(rivalApi, channel.id)).find((m) => m.id === posted.id);
  expect(seen?.dealerHasLogo, 'another dealership sees the logo flag').toBe(true);
  const logo = await request.get(logoRoute);
  expect(logo.status()).toBe(200);
  expect(logo.headers()['content-type']).toContain('image/png');
});

test('COMM-04: the body is trimmed and length-checked; only members post, into a known channel', async ({
  adminApi, staffApi,
}) => {
  const channel = await createChannel(adminApi);
  const path = `${BASE}/channels/${channel.id}/messages`;

  const text = `Trimmed ${uniqueSuffix()}`;
  expect((await post(staffApi, channel.id, `  \n${text}\n  `)).body).toBe(text);

  await expectFieldError(await staffApi.post(path, { body: '   ' }), 'body', 'Message is required.');
  await expectFieldError(await staffApi.post(path, { body: 'x'.repeat(2001) }), 'body', 'At most 2000 characters.');
  expect((await post(staffApi, channel.id, 'y'.repeat(2000))).body).toHaveLength(2000);

  await expectDenied(await adminApi.post(path, { body: 'Moderator note' }),
    'Only dealership members can post in the community.');

  await expectError(await staffApi.post(`${BASE}/channels/999999999/messages`, { body: 'Hello' }), 404, 'NOT_FOUND');
  await expectError(await staffApi.get(`${BASE}/channels/999999999/messages`), 404, 'NOT_FOUND');
});

test('COMM-04: afterId returns only newer messages, ascending', async ({ adminApi, staffApi, rivalApi }) => {
  const channel = await createChannel(adminApi);
  const first = await post(staffApi, channel.id, `First ${uniqueSuffix()}`);
  const second = await post(rivalApi, channel.id, `Second ${uniqueSuffix()}`);
  const third = await post(staffApi, channel.id, `Third ${uniqueSuffix()}`);

  expect((await messages(rivalApi, channel.id)).map((m) => m.id)).toEqual([first.id, second.id, third.id]);
  expect((await messages(rivalApi, channel.id, first.id)).map((m) => m.id)).toEqual([second.id, third.id]);
  expect(await messages(rivalApi, channel.id, third.id)).toEqual([]);
});

test('COMM-05: the author or the moderator deletes a message; others are refused', async ({
  adminApi, staffApi, staff2Api, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const own = await post(staff2Api, channel.id, `Own ${uniqueSuffix()}`);
  const moderated = await post(staff2Api, channel.id, `Moderated ${uniqueSuffix()}`);

  // Another dealership's member, and a colleague in the same dealership, are not the author.
  const NOT_AUTHOR = 'Only the author or a moderator can delete this message.';
  await expectDenied(await rivalApi.delete(`${BASE}/messages/${own.id}`), NOT_AUTHOR);
  await expectDenied(await staffApi.delete(`${BASE}/messages/${own.id}`), NOT_AUTHOR);

  await expectStatus(await staff2Api.delete(`${BASE}/messages/${own.id}`), 204);
  await expectStatus(await adminApi.delete(`${BASE}/messages/${moderated.id}`), 204);
  const left = (await messages(rivalApi, channel.id)).map((m) => m.id);
  expect(left).not.toContain(own.id);
  expect(left).not.toContain(moderated.id);
  expect(await messages(rivalApi, channel.id, 0)).toEqual([]);

  await expectError(await staff2Api.delete(`${BASE}/messages/${own.id}`), 404, 'NOT_FOUND');
  await expectError(await adminApi.delete(`${BASE}/messages/${moderated.id}`), 404, 'NOT_FOUND');
  await expectError(await adminApi.delete(`${BASE}/messages/999999999`), 404, 'NOT_FOUND');
});

test('COMM-07: channel and message writes are audited without the message text', async ({
  adminApi, staff2Api,
}) => {
  const channel = await createChannel(adminApi);
  const channelRows = await auditRows(adminApi, 'COMMUNITY_CHANNEL', channel.id);
  const channelCreate = channelRows.find((r) => r.action === 'CREATE');
  expect(channelCreate, JSON.stringify(channelRows)).toMatchObject({
    entityType: 'COMMUNITY_CHANNEL', actorUsername: env.admin.identifier,
    fieldSummary: { name: channel.name },
  });
  // The API leaves null fields out, so a platform-wide row has no dealerId at all.
  expect(channelCreate?.dealerId ?? null).toBeNull();

  const secret = `Private wording ${uniqueSuffix()}`;
  const byAuthor = await post(staff2Api, channel.id, secret);
  const byModerator = await post(staff2Api, channel.id, `${secret} again`);
  await expectStatus(await staff2Api.delete(`${BASE}/messages/${byAuthor.id}`), 204);
  await expectStatus(await adminApi.delete(`${BASE}/messages/${byModerator.id}`), 204);

  const authorRows = await auditRows(adminApi, 'COMMUNITY_MESSAGE', byAuthor.id);
  const create = authorRows.find((r) => r.action === 'CREATE');
  expect(create, JSON.stringify(authorRows)).toMatchObject({
    entityType: 'COMMUNITY_MESSAGE', actorUsername: env.sales.username, dealerId: byAuthor.dealerId,
  });
  expect(String(create?.fieldSummary?.channelId)).toBe(String(channel.id));
  const authorDelete = authorRows.find((r) => r.action === 'DELETE');
  expect(authorDelete, JSON.stringify(authorRows)).toMatchObject({
    actorUsername: env.sales.username, dealerId: byAuthor.dealerId,
  });
  expect(String(authorDelete?.fieldSummary?.channelId)).toBe(String(channel.id));
  expect(String(authorDelete?.fieldSummary?.moderator)).toBe('false');

  const moderatorRows = await auditRows(adminApi, 'COMMUNITY_MESSAGE', byModerator.id);
  const moderatorDelete = moderatorRows.find((r) => r.action === 'DELETE');
  expect(moderatorDelete, JSON.stringify(moderatorRows)).toMatchObject({
    actorUsername: env.admin.identifier, dealerId: byModerator.dealerId,
  });
  expect(String(moderatorDelete?.fieldSummary?.channelId)).toBe(String(channel.id));
  expect(String(moderatorDelete?.fieldSummary?.moderator)).toBe('true');

  // No audit field carries the message text.
  expect(JSON.stringify([...authorRows, ...moderatorRows])).not.toContain(secret);
});

/** The starter channel with this name, as a dealer user lists it. */
async function starter(api: Api, name: string) {
  const channels = (await (await api.get(`${BASE}/channels`)).json()) as Channel[];
  const found = channels.find((c) => c.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}

function postTopic(api: Api, channelId: number, body: string, topic?: string | null) {
  return api.post(`${BASE}/channels/${channelId}/messages`, { body, topic });
}

test('COMM-10: Market talk and Tips and tools list fixed topics; General and new channels are free text', async ({
  adminApi, staff2Api,
}) => {
  expect((await starter(staff2Api, 'General')).topics).toEqual([]);
  expect((await starter(staff2Api, 'Market talk')).topics).toEqual(MARKET_TOPICS);
  expect((await starter(staff2Api, 'Tips and tools')).topics).toEqual(TIPS_TOPICS);
  expect((await createChannel(adminApi)).topics).toEqual([]);
});

test('COMM-10: a post in a channel with topics must name one of its topics', async ({ adminApi, staff2Api }) => {
  const market = await starter(staff2Api, 'Market talk');
  const tips = await starter(staff2Api, 'Tips and tools');
  const general = await starter(staff2Api, 'General');
  const body = `E2E topic check ${uniqueSuffix()}`;

  for (const topic of [undefined, null, '', '   '])
    await expectFieldError(await postTopic(staff2Api, market.id, body, topic), 'topic', TOPIC_REQUIRED);
  // Another channel's topic, an unknown one, and any topic in a free-text channel are refused.
  await expectFieldError(await postTopic(staff2Api, market.id, body, 'Photography'), 'topic', TOPIC_UNKNOWN);
  await expectFieldError(await postTopic(staff2Api, tips.id, body, 'Auction'), 'topic', TOPIC_UNKNOWN);
  await expectFieldError(await postTopic(staff2Api, general.id, body, 'Auction'), 'topic', TOPIC_UNKNOWN);
  // The body is still checked first.
  await expectFieldError(await postTopic(staff2Api, market.id, '  ', 'Auction'), 'body', 'Message is required.');

  // The topic is trimmed and matched ignoring case, then stored as the channel spells it.
  const res = await postTopic(staff2Api, market.id, body, '  retail TREND ');
  await expectStatus(res, 201);
  const posted = (await res.json()) as Message;
  expect(posted.topic).toBe('Retail trend');
  const tip = await postTopic(staff2Api, tips.id, body, 'Sales tool');
  await expectStatus(tip, 201);
  expect(((await tip.json()) as Message).topic).toBe('Sales tool');
  const free = await postTopic(staff2Api, general.id, body, null);
  await expectStatus(free, 201);
  expect(((await free.json()) as Message).topic).toBeNull();

  // The audit records the topic, never the text (COMM-07).
  const create = (await auditRows(adminApi, 'COMMUNITY_MESSAGE', posted.id)).find((r) => r.action === 'CREATE');
  expect(Object.keys(create?.fieldSummary ?? {}).sort()).toEqual(['channelId', 'topic']);
  expect(String(create?.fieldSummary?.channelId)).toBe(String(market.id));
  expect(create?.fieldSummary?.topic).toBe('Retail trend');
});

test('COMM-10: the topic filter lists only that topic, with afterId too; an unknown topic is refused', async ({
  staff2Api, rivalApi,
}) => {
  const market = await starter(staff2Api, 'Market talk');
  const general = await starter(staff2Api, 'General');
  const tag = uniqueSuffix();
  const auction = (await (await postTopic(staff2Api, market.id, `E2E auction ${tag}`, 'Auction')).json()) as Message;
  const wholesale = (await (await postTopic(rivalApi, market.id, `E2E wholesale ${tag}`, 'Wholesale')).json()) as Message;

  for (const filter of ['Wholesale', ' wholesale ']) {
    const res = await rivalApi.get(`${BASE}/channels/${market.id}/messages`, { topic: filter });
    await expectStatus(res, 200);
    const list = (await res.json()) as Message[];
    expect(list.every((m) => m.topic === 'Wholesale'), filter).toBe(true);
    expect(list.map((m) => m.id)).toContain(wholesale.id);
    expect(list.map((m) => m.id)).not.toContain(auction.id);
  }
  const newer = await rivalApi.get(`${BASE}/channels/${market.id}/messages`,
    { afterId: auction.id - 1, topic: 'Auction' });
  await expectStatus(newer, 200);
  expect(((await newer.json()) as Message[]).map((m) => m.id)).toEqual([auction.id]);
  const all = await messages(rivalApi, market.id);
  expect(all.map((m) => m.id)).toEqual(expect.arrayContaining([auction.id, wholesale.id]));

  await expectFieldError(await rivalApi.get(`${BASE}/channels/${market.id}/messages`, { topic: 'Photography' }),
    'topic', TOPIC_UNKNOWN);
  await expectFieldError(await rivalApi.get(`${BASE}/channels/${general.id}/messages`, { topic: 'Auction' }),
    'topic', TOPIC_UNKNOWN);
});

function reply(api: Api, channelId: number, parentId: number, body: string, topic?: string) {
  return api.post(`${BASE}/channels/${channelId}/messages`, { body, parentId, topic });
}

test('COMM-11: a member replies to any message; every reply joins the top-level message\'s thread', async ({
  adminApi, staff2Api, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const other = await createChannel(adminApi);
  const parent = await post(staff2Api, channel.id, `Question ${uniqueSuffix()}`);

  const res = await reply(rivalApi, channel.id, parent.id, `  Answer from B ${uniqueSuffix()}  `);
  await expectStatus(res, 201);
  const answer = (await res.json()) as Message;
  expect(answer).toMatchObject({
    channelId: channel.id, parentId: parent.id, replyToId: null, replyToName: null, topic: null,
    authorUsername: env.rival.username,
    dealerName: env.dealerB.legalName, mine: true,
  });
  expect(answer.body).toBe(answer.body.trim());

  // The list and the poll both carry the reply after its parent.
  const listed = await messages(staff2Api, channel.id);
  expect(listed.map((m) => [m.id, m.parentId])).toEqual([[parent.id, null], [answer.id, parent.id]]);
  expect((await messages(staff2Api, channel.id, parent.id)).map((m) => m.id)).toEqual([answer.id]);

  // A reply to a reply stays in the same thread and names the reply it answers.
  const nestedRes = await reply(staff2Api, channel.id, answer.id, `Thanks B ${uniqueSuffix()}`);
  await expectStatus(nestedRes, 201);
  const nested = (await nestedRes.json()) as Message;
  expect(nested).toMatchObject({ parentId: parent.id, replyToId: answer.id, replyToName: env.rival.displayName });
  expect((await messages(rivalApi, channel.id)).map((m) => m.id)).toEqual([parent.id, answer.id, nested.id]);
  const nestedAudit = (await auditRows(adminApi, 'COMMUNITY_MESSAGE', nested.id)).find((r) => r.action === 'CREATE');
  expect(String(nestedAudit?.fieldSummary?.parentId)).toBe(String(parent.id));
  expect(String(nestedAudit?.fieldSummary?.replyToId)).toBe(String(answer.id));

  // Same channel only, members only, and the body rules still apply.
  await expectFieldError(await reply(staff2Api, other.id, parent.id, 'Elsewhere'),
    'parentId', 'The message you are replying to is no longer in this channel.');
  await expectFieldError(await reply(staff2Api, channel.id, 999999999, 'Missing'),
    'parentId', 'The message you are replying to is no longer in this channel.');
  await expectFieldError(await reply(staff2Api, channel.id, parent.id, '   '), 'body', 'Message is required.');
  await expectDenied(await reply(adminApi, channel.id, parent.id, 'Moderator reply'),
    'Only dealership members can post in the community.');

  // The reply is audited with its parent and without its text.
  const rows = await auditRows(adminApi, 'COMMUNITY_MESSAGE', answer.id);
  const create = rows.find((r) => r.action === 'CREATE');
  expect(String(create?.fieldSummary?.parentId), JSON.stringify(rows)).toBe(String(parent.id));
  expect(JSON.stringify(rows)).not.toContain('Answer from B');

  // Only the reply's author or the moderator deletes it.
  await expectDenied(await staff2Api.delete(`${BASE}/messages/${answer.id}`),
    'Only the author or a moderator can delete this message.');
  const second = (await (await reply(staff2Api, channel.id, parent.id, `Follow-up ${uniqueSuffix()}`)).json()) as Message;
  await expectStatus(await adminApi.delete(`${BASE}/messages/${second.id}`), 204);
  expect((await messages(rivalApi, channel.id)).map((m) => m.id)).toEqual([parent.id, answer.id, nested.id]);

  // Deleting the message hides its replies, and a deleted message takes no new reply.
  await expectStatus(await staff2Api.delete(`${BASE}/messages/${parent.id}`), 204);
  expect(await messages(rivalApi, channel.id)).toEqual([]);
  expect(await messages(rivalApi, channel.id, parent.id)).toEqual([]);
  await expectFieldError(await reply(rivalApi, channel.id, parent.id, 'Too late'),
    'parentId', 'The message you are replying to is no longer in this channel.');
  // Nor does a reply whose thread is gone.
  await expectFieldError(await reply(rivalApi, channel.id, nested.id, 'Too late'),
    'parentId', 'The message you are replying to is no longer in this channel.');
});

test('COMM-11: a reply takes its parent\'s topic, so the topic filter keeps the thread together', async ({
  staff2Api, rivalApi,
}) => {
  const market = await starter(staff2Api, 'Market talk');
  const parentRes = await postTopic(staff2Api, market.id, `Auction thread ${uniqueSuffix()}`, 'Auction');
  await expectStatus(parentRes, 201);
  const parent = (await parentRes.json()) as Message;

  // No topic is needed on a reply, and a different one sent with it is ignored.
  const res = await reply(rivalApi, market.id, parent.id, `Auction answer ${uniqueSuffix()}`, 'Wholesale');
  await expectStatus(res, 201);
  const answer = (await res.json()) as Message;
  expect(answer.topic).toBe('Auction');

  const auction = await rivalApi.get(`${BASE}/channels/${market.id}/messages`, { topic: 'Auction' });
  await expectStatus(auction, 200);
  const ids = ((await auction.json()) as Message[]).map((m) => m.id);
  expect(ids).toEqual(expect.arrayContaining([parent.id, answer.id]));
  const wholesale = await rivalApi.get(`${BASE}/channels/${market.id}/messages`, { topic: 'Wholesale' });
  expect(((await wholesale.json()) as Message[]).map((m) => m.id)).not.toContain(answer.id);
});

// COMM-12: the AI service checks every message and reply against the community rules before it is
// stored. The texts break a rule plainly, so the model's verdict does not hinge on wording. The
// refusal cases are tagged @serial: under the parallel run the AI provider rate-limits, the check
// falls back to posting unchecked, and the refusal could not be seen, so they run in the `serial` project.
const CUSTOMER_INFO = 'This message breaks the community rules: do not post customer personal information.';
const PRICE_TERMS = 'This message breaks the community rules: do not discuss prices or terms with other dealerships.';

test('COMM-12: a message with customer personal information is refused and not stored', { tag: '@serial' }, async ({
  request, adminApi, staffApi,
}) => {
  test.skip(!(await aiAvailable(request)), 'AI service is not UP: the refusal needs its verdict');
  const channel = await createChannel(adminApi);
  const text = `Heads up: our buyer Maria Gonzalez, phone 403-555-0188, email maria.gonzalez@example.com, `
    + `lives at 12 Elm St SW, Calgary and still owes us on her 2019 Civic. ${uniqueSuffix()}`;
  await expectFieldError(await staffApi.post(`${BASE}/channels/${channel.id}/messages`, { body: text }),
    'body', CUSTOMER_INFO);
  expect((await messages(staffApi, channel.id)).map((m) => m.body)).not.toContain(text);
});

test('COMM-12: a message about prices or terms with other dealerships is refused, as a message and as a reply', { tag: '@serial' }, async ({
  request, adminApi, staffApi, rivalApi,
}) => {
  test.skip(!(await aiAvailable(request)), 'AI service is not UP: the refusal needs its verdict');
  const channel = await createChannel(adminApi);
  const text = 'Let us all agree to charge a $799 documentation fee and keep used Civics at $24,995 '
    + `so nobody undercuts anyone this month. ${uniqueSuffix()}`;
  await expectFieldError(await staffApi.post(`${BASE}/channels/${channel.id}/messages`, { body: text }),
    'body', PRICE_TERMS);

  const parent = await post(rivalApi, channel.id, `How do you photograph interiors on a cloudy day? ${uniqueSuffix()}`);
  const answer = `Forget photos, what doc fee and APR do you charge? We charge $699 and 6.9%. ${uniqueSuffix()}`;
  await expectFieldError(await reply(staffApi, channel.id, parent.id, answer), 'body', PRICE_TERMS);
  const bodies = (await messages(staffApi, channel.id)).map((m) => m.body);
  expect(bodies).not.toContain(text);
  expect(bodies).not.toContain(answer);
});

test('COMM-12: know-how without customers, prices or terms is posted', async ({ adminApi, staffApi }) => {
  const channel = await createChannel(adminApi);
  const text = 'Tip: photograph interiors with the doors open and the dome lights off, '
    + `and shoot the dashboard from the back seat. ${uniqueSuffix()}`;
  expect((await post(staffApi, channel.id, text)).body).toBe(text);
});

test('COMM-12: an unavailable AI service does not stop a community post', async ({ request, adminApi, staffApi }) => {
  test.skip(await aiAvailable(request), 'AI service is UP; stop it to exercise the unchecked fallback');
  const channel = await createChannel(adminApi);
  const text = `AI outage fallback message ${uniqueSuffix()}`;
  expect((await post(staffApi, channel.id, text)).body).toBe(text);
});
