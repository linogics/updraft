import type { Page } from '@playwright/test';

import { CommunityService } from '../src/lib/sync/gen/updraft/v1alpha1/community_pb';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER, socialFake } from './server';

const STATS = {
  v: 1,
  pilot: 'Ranked Pilot',
  date: '2026-07-15',
  site: 'Annecy',
  glider: 'Wing',
  durationS: 3600,
  freeDistanceKm: 42,
  maxAltMsl: 2100,
  maxGain: 900,
  bestClimb: 3.1,
  bestThermalGain: 400
};

/** A feed with one club flight and one public flight, and a profile. `seen` records the requests. */
async function openCommunity(page: Page) {
  const social = socialFake();
  const seen = { includeClubFlights: false, show: undefined as boolean | undefined };
  const profile = { enabled: true, name: NAME, pilotId: 'p-self', showClubFlights: false };
  const pilot = { id: 'p-other', name: 'Sky Walker' };
  await mockServer(page, {
    clubs: { club1: { name: 'Annecy club', members: ['account-a', 'account-b'] } },
    fake: {
      features: [...social.fake.features, Feature.DISCOVER, Feature.COMMUNITY, Feature.COMMUNITY_CLUB_FLIGHTS],
      routes: (router) => {
        social.fake.routes(router);
        router
          .rpc(CommunityService.method.getProfile, () => profile)
          .rpc(CommunityService.method.updateProfile, (req) => {
            seen.show = req.showClubFlights;
            profile.enabled = req.enabled;
            profile.showClubFlights = req.showClubFlights ?? profile.showClubFlights;
            return profile;
          })
          .rpc(CommunityService.method.listFollows, () => ({}))
          .rpc(CommunityService.method.listHighlights, () => ({}))
          .rpc(CommunityService.method.getFeed, (req) => {
            seen.includeClubFlights = req.includeClubFlights;
            return {
              items: [
                {
                  pilot,
                  clubFlight: {
                    clubId: 'club1',
                    clubName: 'Annecy club',
                    flight: {
                      key: 'k1',
                      ownerId: 'account-b',
                      hasTrack: true,
                      summary: new TextEncoder().encode(JSON.stringify(STATS))
                    }
                  }
                },
                {
                  pilot,
                  flight: { id: 'f1', takeoffTime: BigInt(Date.UTC(2026, 6, 14)), distanceKm: 30, hasTrack: true }
                }
              ]
            };
          });
      }
    }
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
  await page.getByRole('link', { name: /^Community/ }).click();

  return { social, seen };
}

const tab = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Community views' }).getByRole('button', { name }).click();

test('a club flight in the feed is marked and takes club reactions', async ({ page }) => {
  const { social, seen } = await openCommunity(page);
  await tab(page, 'Feed');
  const card = page.getByRole('article').first();

  await expect(card).toContainText('Annecy club');
  await expect(page.getByRole('article')).toHaveCount(2);
  expect(seen.includeClubFlights).toBe(true);
  await expect(card.getByRole('link', { name: 'Open track' })).toHaveAttribute('href', '/studio?club=club1&key=k1');
  await expect(card.getByRole('button', { name: 'Report' })).toHaveCount(0);

  await card.getByRole('button', { name: 'Kudos for the flight of Sky Walker, 0' }).click();
  await expect(card.getByRole('button', { name: 'Kudos for the flight of Sky Walker, 1' })).toBeEnabled();
  expect([...social.kudos]).toEqual(['k1']);

  await card.getByRole('button', { name: 'Comments (0)' }).click();
  await card.getByLabel('Write a comment').fill('Great flight');
  await card.getByRole('button', { name: 'Send' }).click();
  await expect(card.getByRole('button', { name: 'Comments (1)' })).toBeVisible();
  expect(social.comments).toMatchObject([{ key: 'k1', text: 'Great flight' }]);
});

/** Makes one call of the server fail, after `mockServer` took the route. */
async function failOnce(page: Page, call: RegExp) {
  let failed = false;
  await page.route(call, async (route) => {
    if (failed || route.request().method() === 'OPTIONS') return route.fallback();

    failed = true;
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: 'failed_precondition', message: 'refused' })
    });
  });
}

test('a kudos that works clears the old error of a club flight', async ({ page }) => {
  await openCommunity(page);
  await failOnce(page, /SocialService\/AddKudos/);
  await tab(page, 'Feed');
  const card = page.getByRole('article').first();
  const kudos = card.getByRole('button', { name: 'Kudos for the flight of Sky Walker, 0' });

  await kudos.click();
  await expect(card.getByRole('alert')).not.toBeEmpty();
  await kudos.click();
  await expect(card.getByRole('button', { name: 'Kudos for the flight of Sky Walker, 1' })).toBeEnabled();
  await expect(card.getByRole('alert')).toHaveCount(0);
});

test('a member list that fails only leaves the mentions of a club flight empty', async ({ page }) => {
  await openCommunity(page);
  await failOnce(page, /ClubService\/ListMembers/);
  await tab(page, 'Feed');
  const card = page.getByRole('article').first();
  const failed = page.waitForResponse((r) => r.url().includes('ListMembers') && r.status() === 400);

  await card.getByRole('button', { name: 'Comments (0)' }).click();
  await failed;
  await expect(card.getByText('No comments yet.')).toBeVisible();
  await expect(card.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
});

test('the club flight setting is saved and needs the profile on', async ({ page }) => {
  const { seen } = await openCommunity(page);
  await tab(page, 'Profile');
  const box = page.getByRole('checkbox', { name: 'Show my club flights to followers in the same club' });

  await expect(box).not.toBeChecked();
  await expect(box).toHaveAccessibleDescription(/same person/);
  await box.check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('The profile was saved.')).toBeVisible();
  expect(seen.show).toBe(true);

  await page.getByRole('checkbox', { name: 'Public profile' }).uncheck();
  await expect(box).toBeDisabled();
});
