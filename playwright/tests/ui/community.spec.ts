import type { Browser, Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/fixtures';
import { Api, aiAvailable, apiLogin, bindOwner, createDealership, expectStatus, uniqueSuffix } from '../../support/api';
import { env } from '../../support/env';

// The dealer community page /community (COMM-01..COMM-05, COMM-10..COMM-12;
// requirements/iteration-3/CR-Community-and-Social-Share-2026-12-02.md). Dealer users of every
// dealership read and post in shared channels; the platform admin moderates and creates channels.
// Tests that post use their own channel, created through the admin API, so parallel runs and the
// 100-message window never mix their messages.

test.describe.configure({ timeout: 90_000 });
const LOAD = { timeout: 30_000 };
// The page polls every 10 seconds; one poll plus the request round trip.
const POLL = { timeout: 25_000 };

// Must match TOKEN_KEY in frontend/react/src/auth/login.ts.
const TOKEN_KEY = 'dealerops.accessToken';

const RULES = 'Share know-how, not customers. Do not post customer personal information, '
  + 'and do not discuss prices or terms with other dealerships.';
const MODERATOR_NOTE = 'Moderators read and remove messages; only dealership members post.';
const EMPTY = 'No messages yet. Start the conversation.';
const STARTER_CHANNELS = ['General', 'Market talk', 'Tips and tools'];
// A 1x1 PNG, accepted by the dealership profile's logo rule.
const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

type Channel = { id: number; name: string; description: string | null; topics: string[] };

async function signInAs(page: Page, username: string, password: string) {
  const login = await apiLogin(page.request, username, password);
  await page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value),
    [TOKEN_KEY, login.accessToken] as const);
  return page;
}

/** A second signed-in browser (another dealership's member) next to the test's own page. */
async function otherBrowserPage(browser: Browser, username: string, password: string) {
  const context = await browser.newContext({ baseURL: env.webUrl });
  return signInAs(await context.newPage(), username, password);
}

async function createChannel(adminApi: Api, prefix = 'E2E UI channel'): Promise<Channel> {
  const res = await adminApi.post('/api/v1/community/channels', {
    name: `${prefix} ${uniqueSuffix()}`, description: 'Created by the community UI spec',
  });
  await expectStatus(res, 201);
  return (await res.json()) as Channel;
}

async function postMessage(api: Api, channelId: number, body: string) {
  await expectStatus(await api.post(`/api/v1/community/channels/${channelId}/messages`, { body }), 201);
}

/** Opens /community from the side menu and selects `channel` when given. */
async function openCommunity(page: Page, channel?: Channel) {
  await page.goto('/dashboard');
  await page.locator('.side-menu').getByRole('link', { name: 'Community', exact: true }).click();
  await expect(page).toHaveURL(/\/community$/);
  await expect(page.getByRole('heading', { name: 'Community', exact: true })).toBeVisible(LOAD);
  if (channel) {
    const button = channelButton(page, channel.name);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
}

function channelButton(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

function messages(page: Page) {
  return page.locator('[aria-label="Messages"]');
}

function article(page: Page, body: string): Locator {
  return messages(page).getByRole('article').filter({ hasText: body });
}

function composer(page: Page) {
  return page.getByRole('textbox', { name: 'Message', exact: true });
}

test('COMM-01: a sales member finds Community in the side menu, with the rules and starter channels', async ({
  page,
}) => {
  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page);
  await expect(page.getByText('Community rules:')).toBeVisible();
  await expect(page.getByText(RULES)).toBeVisible();
  for (const name of STARTER_CHANNELS) await expect(channelButton(page, name)).toBeVisible();
  // Channels are ordered by id, so the first starter channel is selected by default.
  await expect(channelButton(page, 'General')).toHaveAttribute('aria-pressed', 'true');
  await expect(channelButton(page, 'Market talk')).toHaveAttribute('aria-pressed', 'false');
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
});

test('COMM-01: the platform admin finds Community in the side menu, outside the dealer-only area', async ({
  adminPage,
}) => {
  await openCommunity(adminPage);
  await expect(adminPage.getByText(RULES)).toBeVisible();
  await expect(channelButton(adminPage, 'General')).toHaveAttribute('aria-pressed', 'true');
});

test('COMM-03 / COMM-04: a sales member posts and another dealership sees it on the next poll', async ({
  page, browser, adminApi,
}) => {
  const channel = await createChannel(adminApi);
  const body = `E2E hello from dealer A ${uniqueSuffix()}`;

  // Dealer B's owner already has the channel open before the message exists.
  const rivalPage = await otherBrowserPage(browser, env.rival.username, env.rival.password);
  try {
    await openCommunity(rivalPage, channel);
    await expect(rivalPage.getByText(EMPTY)).toBeVisible(LOAD);

    await signInAs(page, env.sales.username, env.sales.password);
    await openCommunity(page, channel);
    await expect(page.getByText(EMPTY)).toBeVisible(LOAD);

    // A whitespace-only message is refused under the composer.
    await composer(page).fill('   ');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Message is required.')).toBeVisible();
    await expect(messages(page).getByRole('article')).toHaveCount(0);

    await composer(page).fill(body);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(composer(page)).toHaveValue('', LOAD);
    const own = article(page, body);
    await expect(own).toBeVisible();
    await expect(own).toContainText(env.sales.displayName);
    await expect(own.locator('.community-message-meta')).toContainText(
      `${env.sales.displayName}${env.sales.username}`);
    await expect(own).not.toContainText('@');
    await expect(own).toContainText(env.dealerA.legalName);
    await expect(own).toContainText('Sales');
    await expect(page.getByText(EMPTY)).toHaveCount(0);

    // Dealer B picks it up from polling, without a reload.
    const seen = article(rivalPage, body);
    await expect(seen).toBeVisible(POLL);
    await expect(seen).toContainText(env.dealerA.legalName);
    await expect(seen).toContainText('Sales');
    await expect(seen.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  } finally {
    await rivalPage.context().close();
  }
});

test('COMM-03: a message shows its dealership\'s logo before the name; a dealership without one shows none', async ({
  page, request, adminApi, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const dealer = await createDealership(adminApi, 'E2E Community Logo');
  const owner = await bindOwner(request, adminApi, dealer.id);
  const profile = (await (await owner.api.get('/api/v1/dealer/profile')).json()) as Record<string, unknown>;
  await expectStatus(await owner.api.patch('/api/v1/dealer/profile', {
    version: profile.version, legalName: profile.legalName, contactPhone: profile.contactPhone,
    contactEmail: profile.contactEmail, contactAddress: profile.contactAddress, logoDataUrl: LOGO,
  }), 200);
  const withLogo = `E2E with logo ${uniqueSuffix()}`;
  const withoutLogo = `E2E without logo ${uniqueSuffix()}`;
  await postMessage(owner.api, channel.id, withLogo);
  await postMessage(rivalApi, channel.id, withoutLogo);

  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page, channel);
  const logo = article(page, withLogo).locator('img.dealer-logo-sm');
  await expect(logo).toHaveAttribute('src', new RegExp(`/api/v1/public/dealers/${dealer.id}/logo$`), LOAD);
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth), LOAD).toBeGreaterThan(0);
  await expect(article(page, withLogo)).toContainText(dealer.legalName);
  await expect(article(page, withoutLogo).locator('img')).toHaveCount(0);
});

test('COMM-03: the username is shown once when it is also the display name', async ({
  page, request, adminApi,
}) => {
  const channel = await createChannel(adminApi);
  const dealer = await createDealership(adminApi, 'E2E Community Names');
  const owner = await bindOwner(request, adminApi, dealer.id);
  await expectStatus(await owner.api.patch('/api/v1/me', { displayName: owner.username, phone: null }), 200);
  const body = `E2E same name ${uniqueSuffix()}`;
  await postMessage(owner.api, channel.id, body);

  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page, channel);
  const meta = article(page, body).locator('.community-message-meta');
  await expect(meta).toBeVisible(LOAD);
  expect((await meta.innerText()).split(owner.username)).toHaveLength(2);
});

test('COMM-05: the author deletes their own message and cannot delete another dealership\'s', async ({
  page, adminApi, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const theirs = `E2E rival message ${uniqueSuffix()}`;
  const mine = `E2E own message ${uniqueSuffix()}`;
  await postMessage(rivalApi, channel.id, theirs);

  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page, channel);
  const rivalArticle = article(page, theirs);
  await expect(rivalArticle).toBeVisible(LOAD);
  await expect(rivalArticle).toContainText(env.rival.displayName);
  await expect(rivalArticle).toContainText(env.dealerB.legalName);
  await expect(rivalArticle).toContainText('Owner');
  await expect(rivalArticle.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);

  await composer(page).fill(mine);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const own = article(page, mine);
  await expect(own).toBeVisible(LOAD);
  await own.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(own).toHaveCount(0, LOAD);
  await expect(rivalArticle).toBeVisible();

  // The removal is stored, not just hidden in this browser.
  await page.reload();
  await channelButton(page, channel.name).click();
  await expect(article(page, theirs)).toBeVisible(LOAD);
  await expect(article(page, mine)).toHaveCount(0);
});

test('COMM-05: the admin moderates every message, has no composer and creates a channel', async ({
  adminPage, adminApi, staff2Api, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const fromA = `E2E dealer A note ${uniqueSuffix()}`;
  const fromB = `E2E dealer B note ${uniqueSuffix()}`;
  await postMessage(staff2Api, channel.id, fromA);
  await postMessage(rivalApi, channel.id, fromB);

  await openCommunity(adminPage, channel);
  await expect(adminPage.getByText(MODERATOR_NOTE)).toBeVisible();
  await expect(composer(adminPage)).toHaveCount(0);
  await expect(adminPage.getByRole('button', { name: 'Send', exact: true })).toHaveCount(0);

  const articleA = article(adminPage, fromA);
  const articleB = article(adminPage, fromB);
  await expect(articleA).toBeVisible(LOAD);
  await expect(articleB).toBeVisible();
  await expect(articleA.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
  await expect(articleB.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();

  // The moderator removes another member's message through the confirmation dialog.
  await articleA.getByRole('button', { name: 'Delete', exact: true }).click();
  await adminPage.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(articleA).toHaveCount(0, LOAD);
  await expect(articleB).toBeVisible();

  // A new channel appears in the list and opens empty.
  const name = `E2E UI new channel ${uniqueSuffix()}`;
  await adminPage.getByRole('textbox', { name: 'Channel name', exact: true }).fill(name);
  await adminPage.getByRole('textbox', { name: 'Channel description', exact: true }).fill('Opened from the admin form');
  await adminPage.getByRole('button', { name: 'Create channel', exact: true }).click();
  const created = channelButton(adminPage, name);
  await expect(created).toBeVisible(LOAD);
  await created.click();
  await expect(created).toHaveAttribute('aria-pressed', 'true');
  await expect(adminPage.getByText(EMPTY)).toBeVisible(LOAD);
  await expect(articleB).toHaveCount(0);
});

test('COMM-03: switching to an empty channel shows the empty state and back shows its messages', async ({
  page, adminApi, staff2Api,
}) => {
  const busy = await createChannel(adminApi);
  const empty = await createChannel(adminApi, 'E2E UI empty channel');
  const body = `E2E switch message ${uniqueSuffix()}`;
  await postMessage(staff2Api, busy.id, body);

  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page, busy);
  await expect(article(page, body)).toBeVisible(LOAD);

  await channelButton(page, empty.name).click();
  await expect(channelButton(page, empty.name)).toHaveAttribute('aria-pressed', 'true');
  await expect(channelButton(page, busy.name)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(EMPTY)).toBeVisible(LOAD);
  await expect(article(page, body)).toHaveCount(0);

  await channelButton(page, busy.name).click();
  await expect(article(page, body)).toBeVisible(LOAD);
  await expect(page.getByText(EMPTY)).toHaveCount(0);
});

test('COMM-10: Market talk requires a topic, tags each message and filters by topic', async ({ page }) => {
  const tag = uniqueSuffix();
  const auctionBody = `E2E auction note ${tag}`;
  const wholesaleBody = `E2E wholesale note ${tag}`;
  await signInAs(page, env.sales.username, env.sales.password);

  // General is free text: no topic select and no filter.
  await openCommunity(page);
  await expect(page.getByRole('combobox', { name: 'Topic', exact: true })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Topic filter' })).toHaveCount(0);

  await channelButton(page, 'Market talk').click();
  await expect(channelButton(page, 'Market talk')).toHaveAttribute('aria-pressed', 'true');
  const topic = page.getByRole('combobox', { name: 'Topic', exact: true });
  const filter = page.getByRole('combobox', { name: 'Topic filter' });
  await expect(topic).toHaveValue('');
  await expect(filter).toHaveValue('');

  // Sending without a topic is refused under the composer.
  await composer(page).fill(auctionBody);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Choose a topic.')).toBeVisible(LOAD);

  await topic.selectOption('Auction');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(composer(page)).toHaveValue('', LOAD);
  await expect(article(page, auctionBody)).toContainText('Auction');

  await topic.selectOption('Wholesale');
  await composer(page).fill(wholesaleBody);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(article(page, wholesaleBody)).toContainText('Wholesale', LOAD);

  // The filter lists one topic and preselects it for the next post.
  await filter.selectOption('Auction');
  await expect(article(page, auctionBody)).toBeVisible(LOAD);
  await expect(article(page, wholesaleBody)).toHaveCount(0);
  await expect(topic).toHaveValue('Auction');

  await filter.selectOption('');
  await expect(article(page, wholesaleBody)).toBeVisible(LOAD);
  await expect(article(page, auctionBody)).toBeVisible();

  // Tips and tools offers its own topics.
  await channelButton(page, 'Tips and tools').click();
  await expect(page.getByRole('combobox', { name: 'Topic filter' }).locator('option'))
    .toHaveText(['All topics', 'Reconditioning', 'Photography', 'Advertising', 'Sales tool']);
});

/** The reply with this text, inside its message's reply list. */
function replyArticle(page: Page, body: string): Locator {
  return messages(page).locator('.community-reply').filter({ hasText: body });
}

test('COMM-11: members reply to a message and to a reply, another dealership sees it on the next poll, and deleting the message removes its replies', async ({
  page, browser, adminApi, rivalApi,
}) => {
  const channel = await createChannel(adminApi);
  const question = `E2E question from B ${uniqueSuffix()}`;
  const answer = `E2E answer from A ${uniqueSuffix()}`;
  await postMessage(rivalApi, channel.id, question);

  const rivalPage = await otherBrowserPage(browser, env.rival.username, env.rival.password);
  try {
    await openCommunity(rivalPage, channel);
    await expect(article(rivalPage, question)).toBeVisible(LOAD);

    await signInAs(page, env.sales.username, env.sales.password);
    await openCommunity(page, channel);
    const thread = article(page, question);
    await expect(thread).toBeVisible(LOAD);

    // The reply box opens under the message; an empty reply is refused there.
    await thread.getByRole('button', { name: 'Reply', exact: true }).click();
    const box = thread.getByRole('textbox', { name: 'Reply', exact: true });
    await expect(box).toBeFocused();
    await thread.getByRole('button', { name: 'Reply', exact: true }).last().click();
    await expect(thread.getByText('Message is required.')).toBeVisible(LOAD);

    await box.fill(answer);
    await thread.locator('form').getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(box).toHaveCount(0, LOAD);
    const mine = replyArticle(page, answer);
    await expect(mine).toBeVisible();
    await expect(mine).toContainText(env.sales.displayName);
    await expect(mine).toContainText(env.dealerA.legalName);
    await expect(mine).toContainText('Sales');
    await expect(mine.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(1);

    // Dealer B picks the reply up from polling, under its own message, without a delete action.
    const seen = replyArticle(rivalPage, answer);
    await expect(seen).toBeVisible(POLL);
    await expect(article(rivalPage, question).locator('.community-replies')).toContainText(answer);
    await expect(seen.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);

    // B answers that reply: the answer stays in the same thread and names whom it answers.
    const followUp = `E2E thanks from B ${uniqueSuffix()}`;
    await seen.getByRole('button', { name: 'Reply', exact: true }).click();
    const rivalBox = article(rivalPage, question).getByRole('textbox', { name: 'Reply', exact: true });
    await expect(rivalBox).toHaveAttribute('placeholder', `Reply to ${env.sales.displayName}`);
    await rivalBox.fill(followUp);
    await article(rivalPage, question).locator('form').getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(replyArticle(rivalPage, followUp)).toContainText(`↪ Reply to ${env.sales.displayName}`, LOAD);
    await expect(replyArticle(page, followUp)).toContainText(`↪ Reply to ${env.sales.displayName}`, POLL);
    await expect(article(page, question).locator('.community-reply')).toHaveCount(2);

    // B deletes its message; the reply goes with it, and stays gone after a reload.
    const rivalThread = article(rivalPage, question);
    await rivalThread.getByRole('button', { name: 'Delete', exact: true }).first().click();
    await rivalPage.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(rivalThread).toHaveCount(0, LOAD);
    await expect(replyArticle(rivalPage, answer)).toHaveCount(0);
    await expect(replyArticle(rivalPage, followUp)).toHaveCount(0);
    await page.reload();
    await channelButton(page, channel.name).click();
    await expect(page.getByText(EMPTY)).toBeVisible(LOAD);
  } finally {
    await rivalPage.context().close();
  }
});

test('COMM-11: the admin has no Reply action but deletes a reply', async ({ page, adminApi, staff2Api, rivalApi }) => {
  const channel = await createChannel(adminApi);
  const question = `E2E admin thread ${uniqueSuffix()}`;
  const answer = `E2E admin reply target ${uniqueSuffix()}`;
  const parent = await (await staff2Api.post(`/api/v1/community/channels/${channel.id}/messages`, { body: question })).json();
  await expectStatus(await rivalApi.post(`/api/v1/community/channels/${channel.id}/messages`,
    { body: answer, parentId: parent.id }), 201);

  await signInAs(page, env.admin.identifier, env.admin.password);
  await openCommunity(page, channel);
  const thread = article(page, question);
  await expect(replyArticle(page, answer)).toBeVisible(LOAD);
  await expect(thread.getByRole('button', { name: 'Reply', exact: true })).toHaveCount(0);

  await replyArticle(page, answer).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(replyArticle(page, answer)).toHaveCount(0, LOAD);
  await expect(thread).toBeVisible();
});

// Tagged @serial like the API refusal cases: it needs the AI verdict, which the parallel run's rate limit can skip.
test('COMM-12: a message against the community rules is refused under the composer and not posted', { tag: '@serial' }, async ({
  page, request, adminApi,
}) => {
  test.skip(!(await aiAvailable(request)), 'AI service is not UP: the refusal needs its verdict');
  const channel = await createChannel(adminApi);
  const body = 'Let us all agree to charge a $799 documentation fee and keep used Civics at $24,995 '
    + `so nobody undercuts anyone this month. ${uniqueSuffix()}`;

  await signInAs(page, env.sales.username, env.sales.password);
  await openCommunity(page, channel);
  await expect(page.getByText(EMPTY)).toBeVisible(LOAD);

  await composer(page).fill(body);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(
    'This message breaks the community rules: do not discuss prices or terms with other dealerships.')).toBeVisible(LOAD);
  // The text stays in the box for the member to fix, and nothing is listed.
  await expect(composer(page)).toHaveValue(body);
  await expect(messages(page).getByRole('article')).toHaveCount(0);
});
