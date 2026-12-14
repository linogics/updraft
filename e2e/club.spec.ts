import { Code } from '@connectrpc/connect';
import type { Page } from '@playwright/test';

import { ClubService } from '../src/lib/sync/gen/updraft/v1alpha1/club_pb';
import { FeedService } from '../src/lib/sync/gen/updraft/v1alpha1/feed_pb';
import { LeagueService } from '../src/lib/sync/gen/updraft/v1alpha1/league_pb';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER, socialFake } from './server';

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
  },
  extra: Parameters<typeof mockServer>[1] = {}
) {
  const server = await mockServer(page, { clubs, ...extra });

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

/** Fills and sends the sign in form, without waiting for its result. */
async function sendSignIn(page: Page) {
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  return sync;
}

async function signIn(page: Page) {
  const sync = await sendSignIn(page);
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
}

test('shows the club rankings and opens a shared flight read-only', async ({ page }) => {
  const { writes } = await mockClubServer(page);
  await page.goto('/');
  // Without a server the Club entry stays a link, and its page says why.
  await expect(page.getByRole('link', { name: /^Club/ })).toHaveAttribute('href', '/club');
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

test('a shared flight in the studio takes kudos and comments', async ({ page }) => {
  const { fake, kudos, comments } = socialFake({});
  await mockClubServer(page, undefined, { fake });
  await page.goto('/');
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();
  await expect(page.getByRole('heading', { name: 'Club', level: 1 })).toBeAttached();
  await page.getByRole('button', { name: 'Flights', exact: true }).click();
  await page
    .getByRole('cell', { name: /^Ranked Pilot/ })
    .getByRole('link')
    .click();
  await page.waitForURL(/\/studio\?.*club=club1&key=/);

  const panel = page.getByRole('region', { name: 'Kudos and comments' });
  await panel.getByRole('button', { name: 'Kudos for the flight of Ranked Pilot, 0' }).click();
  await expect(panel.getByRole('button', { name: 'Kudos for the flight of Ranked Pilot, 1' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  await expect.poll(() => kudos.size).toBe(1);

  await panel.getByLabel('Write a comment').fill('Great flight');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Great flight' })).toBeVisible();
  expect(comments.map((c) => c.text)).toEqual(['Great flight']);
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

  const rowMenu = page.getByRole('button', { name: /^Actions for/ }).first();
  const share = page.getByRole('menuitemcheckbox', { name: /^Share the flight of/ }).first();
  await rowMenu.click();
  await expect(share).toHaveAttribute('aria-checked', 'false');
  await share.click();

  await rowMenu.click();
  await expect(share).toHaveAttribute('aria-checked', 'true', { timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect
    .poll(
      async () => (await server.feed('flights')).some((i) => (i.data?.clubs as string[] | undefined)?.includes(CLUB)),
      {
        timeout: 30_000
      }
    )
    .toBe(true);

  // The original stays private until the pilot allows the download.
  await rowMenu.click();
  const allow = page.getByRole('menuitemcheckbox', { name: /^Let club members download/ }).first();
  await expect(allow).toHaveAttribute('aria-checked', 'false');
  await allow.click();
  await expect
    .poll(async () => (await server.feed('flights')).some((i) => i.data?.allowOriginal === true), { timeout: 30_000 })
    .toBe(true);
  await expect(page.getByRole('alert').filter({ hasText: 'Could not' })).toHaveCount(0);
});

test('a member downloads the file of a shared flight only when the owner allows it', async ({ page }) => {
  const server = await mockClubServer(page);
  await server.other.putItem(
    'flights',
    'open-flight',
    {
      data: {
        pilot: 'Open Pilot',
        hasTrack: true,
        clubs: [CLUB],
        club: { ...STATS, pilot: 'Open Pilot' },
        allowOriginal: true
      },
      times: { pilot: 1, hasTrack: 1, clubs: 1, club: 1, allowOriginal: 1 }
    },
    null
  );
  await server.other.putTrack('open-flight', new TextEncoder().encode('AXXX\n'), 'application/vnd.fai.igc');
  await page.goto('/');
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();
  await page.getByRole('button', { name: 'Flights', exact: true }).click();

  await expect(page.getByRole('cell', { name: /^Ranked Pilot/ }).getByRole('button')).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Download the file of Open Pilot/ }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/^open-pilot-.*\.igc$/);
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
  await page
    .getByRole('button', { name: /^Actions for/ })
    .first()
    .click();
  await page.getByRole('menuitemcheckbox', { name: 'Share with Second club' }).first().click();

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

/** A server with no clubs yet, or the given ones. */
const extrasServer = (page: Page, clubs: Record<string, { name: string; members: string[] }> = {}) =>
  mockServer(page, { clubs });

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
  const answers: string[][] = [];
  await mockServer(page, {
    clubs: {},
    fake: {
      features: [Feature.CLUB_APPLICATIONS],
      routes: (router) =>
        router
          .rpc(ClubService.method.getInvite, () => ({ clubName: 'Hosts', questions: ['Which glider?'] }))
          .rpc(ClubService.method.joinClub, (req) => {
            answers.push(req.answers);

            return { result: { case: 'applicationId', value: 'app1' } };
          })
    }
  });

  await page.goto('/club?join=tok');
  await expect(page.getByText(/Sign in with the Sync button in the logbook/)).toBeVisible();
  await page.getByRole('link', { name: 'Logbook' }).first().click();
  // A pending invite takes the pilot back to the club page right after the sign in.
  await sendSignIn(page);
  await expect(page.getByRole('heading', { name: 'Join Hosts' })).toBeVisible();
  await page.getByLabel('Which glider?').fill('Delta');
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText('Application sent. An admin of Hosts reviews it.')).toBeVisible();
  await expect(page).toHaveURL(/\/club$/);
  expect(answers).toEqual([['Delta']]);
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
  let token = '';
  let pending = [
    { id: 'app1', pilot: { id: 'account-b', name: 'Pilot' }, questions: ['Why us?'], answers: ['Love flying'] }
  ];
  const server = await mockServer(page, {
    clubs: {},
    fake: {
      features: [Feature.CLUB_APPLICATIONS],
      routes: (router) =>
        router
          .rpc(ClubService.method.listApplications, () => ({ applications: pending }))
          .rpc(ClubService.method.acceptApplication, async () => {
            pending = [];
            await server.other.joinClub(token, []);

            return {};
          })
          .rpc(ClubService.method.rejectApplication, () => {
            pending = [];

            return {};
          })
    }
  });
  await openClub(page);
  await createClub(page, 'Gate');
  token = await inviteToken(page);

  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  const apps = page.getByRole('region', { name: 'Applications' });
  await expect(apps.getByText('Love flying')).toBeVisible();
  await apps.getByRole('button', { name: 'Accept Pilot' }).click();

  await expect(apps.getByText('No open applications.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Members' }).getByRole('listitem')).toHaveCount(2);

  await server.other.leaveClub('club-new-1');
  pending = [{ id: 'app2', pilot: { id: 'account-b', name: 'Pilot' }, questions: ['Why us?'], answers: ['Again'] }];
  await page.getByRole('button', { name: 'Rankings' }).click();
  await page.getByRole('button', { name: 'Manage' }).click();
  await apps.getByRole('button', { name: 'Reject Pilot' }).click();
  await expect(apps.getByText('No open applications.')).toBeVisible();
  expect(await server.other.listClubs()).toHaveLength(0);
});

test('club tags are managed by an admin and filter the club feed', async ({ page }) => {
  const tags: string[] = [];
  const entry = (key: string, tag: string) => ({
    key,
    ownerId: 'account-b',
    version: '1',
    hasTrack: true,
    summary: new TextEncoder().encode(JSON.stringify(STATS)),
    tags: [tag]
  });
  await mockServer(page, {
    clubs: { c1: { name: 'Tagged', members: ['account-a', 'account-b'] } },
    fake: {
      features: [Feature.CLUB_TAGS],
      routes: (router) =>
        router
          .rpc(ClubService.method.listClubTags, () => ({ tags: tags.map((name) => ({ name })) }))
          .rpc(ClubService.method.putClubTag, (req) => {
            tags.push(req.name);

            return {};
          })
          // eslint-disable-next-line @typescript-eslint/require-await -- a stream implementation is an async generator
          .rpc(FeedService.method.listClubFlights, async function* () {
            yield { flights: [entry('f-xc', 'xc'), entry('f-fun', 'fun')], cursor: '1' };
          })
    }
  });

  await openClub(page);
  await page.getByRole('button', { name: 'Rankings' }).waitFor();
  await page.getByRole('button', { name: 'Manage' }).click();
  const region = page.getByRole('region', { name: 'Club tags' });
  await region.getByLabel('New tag').fill('xc');
  await region.getByRole('button', { name: 'Add' }).click();
  await expect(region.getByLabel('Name of the tag xc')).toBeVisible();
  expect(tags).toEqual(['xc']);

  await page.getByRole('button', { name: 'Flights' }).click();
  await expect(page.getByRole('row')).toHaveCount(3);
  await page.getByLabel('Tag', { exact: true }).selectOption('xc');
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('cell', { name: 'fun' })).toHaveCount(0);
});

test('a server with the league shows the season leaderboard and the fly days', async ({ page }) => {
  // Both answers point at the shared flight the kit holds.
  let key = '';
  const server = await mockClubServer(page, undefined, {
    fake: {
      features: [Feature.LEAGUE, Feature.FLY_DAYS],
      routes: (router) =>
        router
          .rpc(LeagueService.method.getLeaderboard, () => ({
            analysisVersion: 'v1',
            entries: [
              { rank: 1, pilot: { id: 'account-b', name: 'Ranked Pilot' }, points: 18.04, distanceKm: 18, keys: [key] }
            ]
          }))
          .rpc(FeedService.method.listFlyDays, () => ({
            flyDays: [{ date: '2026-07-15', site: 'Annecy', keys: [key], pilotCount: 1 }],
            nextPageToken: ''
          }))
    }
  });
  await server.me.listClubFlights(CLUB, null, 100, (p) => void (key = p.items[0].key));

  await page.goto('/');
  await signIn(page);
  await page.getByRole('link', { name: /^Club/ }).click();

  const season = page.getByLabel('Season');
  await season.selectOption('2026');
  const row = page.getByRole('region', { name: /^XC points/ }).getByRole('row', { name: /^1 .* 18\.04/ });
  await expect(row).toBeVisible();
  await expect(page.getByText(/^Scored with analysis/)).toBeVisible();

  await page.getByRole('button', { name: 'Fly days' }).click();
  await expect(page.getByText('Jul 15, 2026')).toBeVisible();
  await expect(page.getByText('1 flights, 1 pilots')).toBeVisible();
  const link = page.getByRole('link', { name: /Open the flights of 2026-07-15/ });
  const real = new URL((await link.getAttribute('href'))!, 'http://x').searchParams.get('key')!;
  await link.click();
  await page.waitForURL(/\/studio\?.*club=club1&key=/);
  await expect(page.getByText('Showing 20 of')).toHaveCount(0);

  // A day with more flights than the studio opens says so.
  const keys = [real, ...Array.from({ length: 20 }, (_, i) => `gone-${i}`)];
  await page.goto(`/studio?club=${CLUB}&${keys.map((k) => `key=${k}`).join('&')}`);
  await expect(page.getByText('Showing 20 of 21 flights.')).toBeVisible();
});
