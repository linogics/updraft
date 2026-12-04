import { Code } from '@connectrpc/connect';
import { straight } from '@linogics/updraft-analysis/domain/testing/tracks';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER } from './server';

const CLUB = 'club1';

const STATS = {
  v: 1,
  pilot: 'Ranked Pilot',
  date: '2026-07-15',
  site: 'Annecy',
  glider: null,
  durationS: 3600,
  freeDistanceKm: 42,
  maxAltMsl: 2100,
  maxGain: 900,
  bestClimb: 3.1,
  bestThermalGain: 400,
  xc: { league: 'XContest', points: 55.5, distanceKm: 42, kind: 'free' }
};

const FIXES = Array.from({ length: 120 }, (_, i) => ({
  t: Date.UTC(2026, 6, 15, 10) + i * 30_000,
  lat: 45.9 + i * 0.0005,
  lon: 6.2 + i * 0.0005,
  alt: 1500 + Math.sin(i / 10) * 200
}));

/** A server with a club and one flight another pilot shared with it. */
async function mockClubServer(
  page: Page,
  clubs: Record<string, { name: string; members: string[] }> = {
    [CLUB]: { name: 'Annecy club', members: ['account-a', 'account-b'] }
  }
) {
  const server = await mockServer(page, { clubs });

  const first = Object.keys(clubs)[0];
  await server.other.putItem(
    'flights',
    'shared-flight',
    {
      data: { pilot: 'Ranked Pilot', hasTrack: true, clubs: [first], club: STATS },
      times: { pilot: 1, hasTrack: 1, clubs: 1, club: 1 }
    },
    null
  );
  await server.other.putFixes('shared-flight', FIXES);
  return server;
}

async function signIn(page: Page) {
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
}

test('shows the club rankings and opens a shared flight read-only', async ({ page }) => {
  const { writes } = await mockClubServer(page);
  await page.goto('/');
  await expect(page.getByText('Sign in to a server in the logbook to see your club.')).toBeVisible();
  await signIn(page);

  await page.getByRole('link', { name: /^Club/ }).click();
  await expect(page.getByRole('heading', { name: 'Club', level: 1 })).toBeAttached();

  const points = page.getByRole('region', { name: 'XC points (XContest)' });
  const row = points.getByRole('listitem').filter({ hasText: 'Ranked Pilot' });
  await expect(row.getByRole('img', { name: 'Gold' })).toBeVisible();
  await expect(row).toContainText('55.50');

  await page.getByRole('button', { name: 'Flights' }).click();
  await expect(page.getByRole('cell', { name: /^Ranked Pilot/ })).toBeVisible();

  await page
    .getByRole('cell', { name: /^Ranked Pilot/ })
    .getByRole('link')
    .click();
  await page.waitForURL(/\/studio\?.*club=club1&key=/);
  await expect(page.getByRole('navigation', { name: 'Outliner' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('not available')).toHaveCount(0);

  // Opening a club flight must not write anything to the server or save the flight locally.
  expect(writes).toEqual([]);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'load demo flights' })).toBeVisible();
});

test('a totals pilot filters the flights and the menu marks the current page', async ({ page }) => {
  await mockClubServer(page);
  await page.goto('/');
  await signIn(page);

  const menu = page.getByRole('navigation', { name: 'Tools' });
  await expect(menu.getByRole('link', { name: /^Logbook/ })).toHaveAttribute('aria-current', 'page');
  await menu.getByRole('link', { name: /^Club/ }).click();
  await expect(menu.getByRole('link', { name: /^Club/ })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: /^Logbook/ })).not.toHaveAttribute('aria-current', 'page');

  await page.getByRole('region', { name: 'Total airtime' }).getByRole('button', { name: 'Ranked Pilot' }).click();
  await expect(page.getByText('Flights of Ranked Pilot')).toBeVisible();
  await expect(page.getByRole('cell', { name: /^Ranked Pilot/ })).toBeVisible();

  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByText('Flights of Ranked Pilot')).toHaveCount(0);

  await menu.getByRole('link', { name: /^Logbook/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(menu.getByRole('link', { name: /^Logbook/ })).toHaveAttribute('aria-current', 'page');
});

test('the menu is shown on the converter', async ({ page }) => {
  await page.goto('/convert');
  const menu = page.getByRole('navigation', { name: 'Tools' });
  await expect(menu.getByRole('link', { name: /^Convert/ })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: /^Logbook/ })).toBeVisible();
});

test('sharing a flight from the logbook uploads it as shared with the club', async ({ page }) => {
  const server = await mockClubServer(page);
  await page.goto('/');
  await signIn(page);
  await page.getByRole('button', { name: 'load demo flights' }).click();
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');

  const share = page.getByRole('button', { name: /^Share the flight of/ }).first();
  await expect(share).toHaveAttribute('aria-pressed', 'false');
  await share.click();

  await expect(share).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await expect
    .poll(
      async () => (await server.feed('flights')).some((i) => (i.data?.clubs as string[] | undefined)?.includes(CLUB)),
      {
        timeout: 30_000
      }
    )
    .toBe(true);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not' })).toHaveCount(0);
});

test('a pilot in two clubs picks one and shares with each separately', async ({ page }) => {
  const server = await mockClubServer(page, {
    [CLUB]: { name: 'Annecy club', members: ['account-a', 'account-b'] },
    club2: { name: 'Second club', members: ['account-a'] }
  });
  await page.goto('/');
  await signIn(page);

  await page.getByRole('link', { name: /^Club/ }).click();
  await page.getByLabel('Club', { exact: true }).selectOption({ label: 'Second club' });
  await expect(page.getByText('No shared flights yet')).toBeVisible();
  await page.getByLabel('Club', { exact: true }).selectOption({ label: 'Annecy club' });
  await expect(page.getByRole('region', { name: 'XC points (XContest)' })).toBeVisible();

  await page.getByRole('link', { name: /^Logbook/ }).click();
  await page.getByRole('button', { name: 'load demo flights' }).click();
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  await page.getByText('Share', { exact: true }).first().click();
  await page.getByLabel('Share with Second club').first().check();

  await expect
    .poll(
      async () =>
        (await server.feed('flights')).some((i) => (i.data?.clubs as string[] | undefined)?.join() === 'club2'),
      {
        timeout: 30_000
      }
    )
    .toBe(true);
});

test('shows the empty state for a pilot who is in no club', async ({ page }) => {
  await mockServer(page, { clubs: { club1: { name: 'Other', members: ['account-b'] } } });
  await page.goto('/');
  await signIn(page);

  await page.getByRole('link', { name: /^Club/ }).click();
  await expect(page.getByText('Create one or open an invite link.')).toBeVisible();
});

/** A server with no clubs yet and the optional club features on. */
const extrasServer = (page: Page, clubs: Record<string, { name: string; members: string[] }> = {}) =>
  mockServer(page, { clubs, clubExtras: true });

async function openClub(page: Page) {
  await page.goto('/');
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();
}

async function createClub(page: Page, name: string, questions = '') {
  await page.getByRole('button', { name: 'New club' }).click();
  const dialog = page.getByRole('dialog', { name: 'New club' });
  await dialog.getByLabel('Name').fill(name);
  if (questions) await dialog.getByLabel('Questions for new members').fill(questions);
  await dialog.getByRole('button', { name: 'Create club' }).click();
  await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
}

/** Creates an invite link of the open club and returns its token. */
async function inviteToken(page: Page) {
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await expect(page.locator('canvas')).toBeVisible();
  return new URL(link).searchParams.get('join') ?? '';
}

test('creates a club, a second pilot joins with the invite, roles change, ownership moves and the owner leaves', async ({
  page
}) => {
  const server = await extrasServer(page);
  page.on('dialog', (d) => void d.accept());
  await openClub(page);
  await expect(page.getByText('Create one or open an invite link.')).toBeVisible();

  await createClub(page, 'Fresh club');
  await expect(page.getByText('Your role: Owner')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave club' })).toBeDisabled();
  const token = await inviteToken(page);
  expect(await server.other.joinClub(token, [])).toMatchObject({ kind: 'joined' });

  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  const members = page.getByRole('region', { name: 'Members' });
  await expect(members.getByRole('listitem')).toHaveCount(2);

  await members.getByLabel('Role of Pilot').selectOption('admin');
  await expect.poll(async () => (await server.other.listMembers('club-new-1')).at(1)?.role).toBe('admin');

  await members.getByRole('button', { name: 'Make Pilot the owner' }).click();
  await expect(page.getByText('Your role: Admin')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave club' })).toBeEnabled();

  await page.getByRole('button', { name: 'Leave club' }).click();
  await expect(page.getByText('Create one or open an invite link.')).toBeVisible();
  expect((await server.other.listClubs()).map((c) => c.name)).toEqual(['Fresh club']);
});

test('an admin removes a member and the owner deletes the club', async ({ page }) => {
  const server = await extrasServer(page);
  page.on('dialog', (d) => void d.accept());
  await openClub(page);
  await createClub(page, 'Short lived');
  await server.other.joinClub(await inviteToken(page), []);

  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('button', { name: 'Remove Pilot' }).click();
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('listitem')).toHaveCount(1);
  expect(await server.other.listClubs()).toEqual([]);

  await page.getByRole('button', { name: 'Delete club' }).click();
  await expect(page.getByText('Create one or open an invite link.')).toBeVisible();
  expect(await server.me.listClubs()).toEqual([]);
});

test('an invite link asks a signed out pilot to sign in, then answers the questions and files an application', async ({
  page
}) => {
  const server = await extrasServer(page, { c1: { name: 'Hosts', members: ['account-b'] } });
  const host = await server.other.updateClub('c1', { name: 'Hosts', description: '', questions: ['Which glider?'] });
  const { token } = await server.other.createInvite(host.id);

  await page.goto(`/club?join=${token}`);
  await expect(page.getByText(/Sign in with the Sync button in the logbook/)).toBeVisible();
  await page.getByRole('link', { name: 'Logbook' }).first().click();
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();

  await expect(page.getByRole('heading', { name: 'Join Hosts' })).toBeVisible();
  await page.getByLabel('Which glider?').fill('Delta');
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText('Application sent. An admin of Hosts reviews it.')).toBeVisible();
  await expect(page).toHaveURL(/\/club$/);

  const [app] = await server.other.listApplications('c1');
  expect(app.answers).toEqual(['Delta']);
  await server.other.acceptApplication('c1', app.id);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('No shared flights yet')).toBeVisible();
});

test('an invite link without questions joins at once and a bad link says so', async ({ page }) => {
  const server = await extrasServer(page, { c1: { name: 'Open club', members: ['account-b'] } });
  const { token } = await server.other.createInvite('c1');

  await page.goto('/');
  await signIn(page);
  await page.goto(`/club?join=${token}`);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.getByText('You joined Open club.')).toBeVisible();
  expect((await server.me.listClubs()).map((c) => c.name)).toEqual(['Open club']);

  await page.goto('/club?join=nope');
  await expect(page.getByText('This invite link is not valid.')).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('updraft_join'))).toBeNull();

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText('This invite link is not valid.')).toHaveCount(0);
});

test('an admin picks the expiry of an invite, sees the open invites and revokes one', async ({ page }) => {
  const server = await extrasServer(page);
  page.on('dialog', (d) => void d.accept());
  await openClub(page);
  await createClub(page, 'Lifetime');

  await page.getByLabel('Valid for').selectOption({ label: '1 day' });
  const token = await inviteToken(page);
  const open = page.getByRole('region', { name: 'Invite link' }).getByRole('listitem');
  await expect(open).toHaveCount(1);

  await open.getByRole('button', { name: 'Revoke' }).click();
  await expect(open).toHaveCount(0);
  await expect(server.other.getInvite(token)).rejects.toMatchObject({ code: Code.NotFound });
});

test('an admin accepts and rejects applications', async ({ page }) => {
  const server = await extrasServer(page);
  await openClub(page);
  await createClub(page, 'Gate', 'Why us?');
  const token = await inviteToken(page);
  await server.other.joinClub(token, ['Love flying']);

  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  const apps = page.getByRole('region', { name: 'Applications' });
  await expect(apps.getByText('Love flying')).toBeVisible();
  await apps.getByRole('button', { name: 'Accept Pilot' }).click();

  await expect(apps.getByText('No open applications.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('listitem')).toHaveCount(2);

  await server.other.leaveClub('club-new-1');
  await server.other.joinClub(token, ['Again']);
  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  await apps.getByRole('button', { name: 'Reject Pilot' }).click();
  await expect(apps.getByText('No open applications.')).toBeVisible();
  expect(await server.other.listClubs()).toHaveLength(0);
});

test('club tags are managed by an admin and filter the club feed', async ({ page }) => {
  const server = await extrasServer(page, { c1: { name: 'Tagged', members: ['account-a', 'account-b'] } });
  const times = { pilot: 1, hasTrack: 1, clubs: 1, club: 1, tags: 1 };
  for (const [id, tags] of [
    ['f-xc', ['xc']],
    ['f-fun', ['fun']]
  ] as const) {
    await server.other.putItem(
      'flights',
      id,
      { data: { pilot: 'Ranked Pilot', hasTrack: true, clubs: ['c1'], club: STATS, tags }, times },
      null
    );
  }

  await openClub(page);
  await page.getByRole('button', { name: 'Rankings' }).waitFor();
  await page.getByRole('button', { name: 'Manage' }).click();
  const tags = page.getByRole('region', { name: 'Club tags' });
  await tags.getByLabel('New tag').fill('xc');
  await tags.getByRole('button', { name: 'Add' }).click();
  await expect(tags.getByLabel('Name of the tag xc')).toBeVisible();
  expect(await server.me.listClubTags('c1')).toEqual(['xc']);

  await page.getByRole('button', { name: 'Flights' }).click();
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.getByLabel('Tag', { exact: true }).selectOption('xc');
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('cell', { name: 'fun' })).toHaveCount(0);
});

test('a server with the league shows the season leaderboard and the fly days', async ({ page }) => {
  // The server scores the track on the first call.
  test.setTimeout(150_000);
  const server = await mockServer(page, {
    clubs: { [CLUB]: { name: 'Annecy club', members: ['account-a', 'account-b'] } },
    league: true
  });
  const fixes = straight(
    { t: Date.UTC(2026, 6, 15, 10), lat: 45.9, lon: 6.2, alt: 1500 },
    { headingDeg: 90, speed: 10, climb: 0, duration: 1800, dt: 60 }
  );
  const data = {
    pilot: 'Ranked Pilot',
    date: '2026-07-15',
    site: 'Annecy',
    sourceName: 'a.igc',
    hasTrack: true,
    clubs: [CLUB]
  };
  await server.other.putItem(
    'flights',
    'shared-flight',
    {
      data: { ...data, club: STATS },
      times: { pilot: 1, date: 1, site: 1, sourceName: 1, hasTrack: 1, clubs: 1, club: 1 }
    },
    null
  );
  await server.other.putFixes('shared-flight', fixes);

  await page.goto('/');
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();

  const season = page.getByLabel('Season');
  await season.selectOption('2026');
  const row = page.getByRole('region', { name: /^XC points/ }).getByRole('row', { name: /^1 .* 18\.04/ });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^Scored with analysis/)).toBeVisible();

  await page.getByRole('button', { name: 'Fly days' }).click();
  await expect(page.getByText('2026-07-15')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('1 flights, 1 pilots')).toBeVisible();
  const link = page.getByRole('link', { name: /Open the flights of 2026-07-15/ });
  const real = new URL((await link.getAttribute('href'))!, 'http://x').searchParams.get('key')!;
  await link.click();
  await page.waitForURL(/\/studio\?.*club=club1&key=/);
  await expect(page.getByText('Showing 20 of')).toHaveCount(0);

  // A day with more flights than the studio opens says so.
  const keys = [real, ...Array.from({ length: 20 }, (_, i) => `gone-${i}`)];
  await page.goto(`/studio?club=${CLUB}&${keys.map((k) => `key=${k}`).join('&')}`);
  await expect(page.getByText('Showing 20 of 21 flights.')).toBeVisible({ timeout: 60_000 });
});
