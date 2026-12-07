// Every value can be overridden through the environment. The defaults target the private stack
// started by scripts/e2e-stack.sh (its own database), so test data never lands in the shared
// development database; the account defaults are local-only and never valid elsewhere.
const webUrl = (process.env.E2E_WEB_URL ?? `http://localhost:${process.env.E2E_WEB_PORT || '5175'}`).replace(/\/$/, '');
const gatewayUrl = (process.env.E2E_GATEWAY_URL ?? `http://127.0.0.1:${process.env.E2E_GATEWAY_PORT || '18080'}`).replace(/\/$/, '');

// Fail during configuration loading, before setup or any spec can write to the shared stack.
// Remote-seed opt-in must not bypass this local development safeguard.
const sharedPorts = new Set(['5174', '8080', '8081', '8082']);
for (const value of [webUrl, gatewayUrl]) {
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname.endsWith('.localhost')
    || url.hostname.startsWith('127.') || url.hostname === '[::1]';
  if (local && sharedPorts.has(url.port)) {
    throw new Error(`E2E target uses a shared development port: ${url.origin}. Use the private test stack.`);
  }
}

function isLocalUrl(url: string) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
}

/** The three dealership tiers; the wire values of `membership.dealer_role` (design/15 §2.5). */
export type DealerRole = 'OWNER' | 'MANAGER' | 'SALES';

/** `dealerRole`: the tier the seed puts the account on; `SALES` when omitted (design/21 AUTH-26). */
export type Account = { username: string; displayName: string; email: string; password: string; dealerRole?: DealerRole };

export type SeedDealer = {
  legalName: string;
  contactPhone: string;
  contactEmail: string;
  contactAddress: string;
  // Admin registration details, required when a dealership is created (DLR-01–DLR-03).
  dealerNumber: string;
  hstNumber: string;
  mailingAddress: string;
  staff: Account[];
};

const staffPassword = process.env.E2E_STAFF_PASSWORD ?? 'e2e-staff-pass-1';

function staff(username: string, displayName: string): Account {
  return { username, displayName, email: `${username}@example.com`, password: staffPassword };
}

// The team's standard dealer-user account for role walkthroughs (`npm run test:roles`). It
// exists in the shared development database and is seeded into the private stack so the same
// sign-in works in both; local-only, like the admin default.
const dealerUser: Account = {
  username: process.env.E2E_DEALER_USER ?? 'lafe',
  displayName: 'Lafe',
  email: 'lafe@example.com',
  password: process.env.E2E_DEALER_PASSWORD ?? 'admin1234',
  dealerRole: 'MANAGER',
};

// Dealer A has two staff (shared-data checks, AUTH-06); dealer B exists for isolation checks.
// Each dealership needs exactly one owner, and the owner must be listed FIRST: the platform admin
// binds the first owner directly and only files a join request after that (CR role hierarchy §2).
// Dealer A covers all three tiers: e2e.staff is the owner, the dealer user is a manager and
// e2e.staff2 is a sales member.
const dealerA: SeedDealer = {
  legalName: process.env.E2E_DEALER_NAME ?? 'E2E Motors',
  contactPhone: '403-555-0199',
  contactEmail: 'e2e.dealer@example.com',
  contactAddress: '1 Test Street, Calgary, AB',
  dealerNumber: 'E2E-MOTORS',
  hstNumber: '123456789RT0001',
  mailingAddress: 'PO Box 1, Calgary, AB',
  staff: [
    { ...staff(process.env.E2E_STAFF_USER ?? 'e2e.staff', 'E2E Staff'), dealerRole: 'OWNER' },
    staff('e2e.staff2', 'E2E Staff Two'),
    dealerUser,
  ],
};

const dealerB: SeedDealer = {
  legalName: 'E2E Rival Autos',
  contactPhone: '403-555-0288',
  contactEmail: 'e2e.rival@example.com',
  contactAddress: '2 Other Road, Calgary, AB',
  dealerNumber: 'E2E-RIVAL',
  hstNumber: '987654321RT0001',
  mailingAddress: 'PO Box 2, Calgary, AB',
  staff: [{ ...staff('e2e.rival', 'E2E Rival Staff'), dealerRole: 'OWNER' }],
};

export const env = {
  webUrl,
  gatewayUrl,
  isLocal: isLocalUrl(webUrl) && isLocalUrl(gatewayUrl),
  // Seeding writes dealerships and staff accounts; remote targets must opt in.
  allowRemoteSeed: process.env.E2E_ALLOW_REMOTE_SEED === '1',
  admin: {
    identifier: process.env.E2E_ADMIN_USER ?? 'admin',
    password: process.env.E2E_ADMIN_PASSWORD ?? 'admin123',
  },
  staffPassword,
  dealers: [dealerA, dealerB],
  dealerA,
  dealerB,
  dealerName: dealerA.legalName,
  /** Dealer A's owner (`e2e.staff`): the dealership profile and its join requests. */
  staff: dealerA.staff[0],
  /** Dealer A's sales member (`e2e.staff2`): business data only, no Team page. */
  staff2: dealerA.staff[1],
  /** Dealer B's owner (`e2e.rival`), for tenancy isolation. */
  rival: dealerB.staff[0],
  /** Dealer A's manager (`lafe`): Team and the dealership audit log, no profile or join requests. */
  dealerUser,
  owner: dealerA.staff[0],
  manager: dealerUser,
  sales: dealerA.staff[1],
};
