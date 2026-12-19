import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, type SeedComment, SERVER, socialFake } from './server';

// The club feed drops a summary that does not have every field.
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

/** A club with the signed in pilot and the pilot who shared one flight. */
async function openClub(page: Page, unread = 0, seed: SeedComment[] = []) {
  const social = socialFake({ unread, seed });
  const server = await mockServer(page, {
    clubs: { club1: { name: 'Annecy club', members: ['account-a', 'account-b'] } },
    fake: social.fake
  });
  await server.other.putItem(
    'flights',
    'shared-flight',
    {
      data: {
        pilot: 'Ranked Pilot',
        hasTrack: true,
        clubs: ['club1'],
        club: STATS
      },
      times: { pilot: 1, hasTrack: 1, clubs: 1, club: 1 }
    },
    null
  );
  await server.other.putFixes('shared-flight', [
    { t: Date.UTC(2026, 6, 15, 10), lat: 45.9, lon: 6.2, alt: 1500 },
    { t: Date.UTC(2026, 6, 15, 10, 0, 30), lat: 45.9005, lon: 6.2005, alt: 1520 }
  ]);

  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
  await page.getByRole('link', { name: /^Club/ }).click();
  await page.getByRole('group', { name: 'Club views' }).getByRole('button', { name: 'Flights' }).click();

  return social;
}

const openComments = (page: Page) =>
  page.getByRole('button', { name: /^Comments on the flight of Ranked Pilot/ }).click();

test('kudos on a club flight toggle and reach the server', async ({ page }) => {
  const { kudos } = await openClub(page);
  const button = page.getByRole('button', { name: 'Kudos for the flight of Ranked Pilot, 0' });

  await button.click();
  const given = page.getByRole('button', { name: 'Kudos for the flight of Ranked Pilot, 1' });
  await expect(given).toHaveAttribute('aria-pressed', 'true');
  await expect(given).toBeEnabled();
  expect(kudos.size).toBe(1);

  await given.click();
  await expect(page.getByRole('button', { name: 'Kudos for the flight of Ranked Pilot, 0' })).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  await expect.poll(() => kudos.size).toBe(0);
});

test('a pilot adds, edits and deletes a comment', async ({ page }) => {
  const { comments } = await openClub(page);
  await openComments(page);

  const box = page.getByLabel('Write a comment');
  await box.fill('Great flight');
  await page.getByRole('button', { name: 'Send' }).click();
  const item = page.getByRole('listitem').filter({ hasText: 'Great flight' });
  await expect(item).toBeVisible();
  expect(comments.map((c) => c.text)).toEqual(['Great flight']);

  await item.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Write a comment').first().fill('Great glide');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Great glide' })).toContainText('edited');
  expect(comments.map((c) => c.text)).toEqual(['Great glide']);

  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No comments yet.')).toBeVisible();
  expect(comments).toEqual([]);
});

test('a kudos on a comment lifts it into the top comments', async ({ page }) => {
  const { commentKudos } = await openClub(page, 0, [{ text: 'Nice thermal at the Dents', kudos: 1 }]);
  await openComments(page);
  await expect(page.getByText('Nice thermal at the Dents')).toBeVisible();
  const top = page.getByRole('region', { name: 'Top comments' });
  await expect(top).toBeHidden();

  await page.getByRole('button', { name: 'Kudos for the comment of Ranked Pilot, 1' }).click();
  await expect(page.getByRole('button', { name: 'Kudos for the comment of Ranked Pilot, 2' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(commentKudos.get('seed1')).toEqual({ count: 2, given: true });
  await expect(top).toContainText('Nice thermal at the Dents');
});

test('the top comments block shows a comment on a page not loaded yet', async ({ page }) => {
  const newer = Array.from({ length: 20 }, (_, i) => ({ text: `Comment ${i}`, kudos: 0 }));
  await openClub(page, 0, [{ text: 'Old classic', kudos: 2 }, ...newer]);
  await openComments(page);

  await expect(page.getByRole('region', { name: 'Top comments' })).toContainText('Old classic');
  await expect(page.getByText('Old classic')).toHaveCount(1);
});

test('a mention is picked from the list by keyboard', async ({ page }) => {
  const { comments } = await openClub(page);
  await openComments(page);

  const box = page.getByLabel('Write a comment');
  await box.fill('Thanks @');
  const list = page.getByRole('listbox', { name: 'Club members' });
  await expect(list.getByRole('option')).not.toHaveCount(0);

  await box.press('ArrowDown');
  const choice = list.getByRole('option', { selected: true });
  const name = (await choice.innerText()).trim();
  await box.press('Enter');
  await expect(list).toBeHidden();
  await expect(box).toHaveValue(new RegExp(`^Thanks @${name}`));

  await page.getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => comments[0]?.mentionIds.length).toBe(1);
});

test('the bell shows the unread count and opening it marks the list read', async ({ page }) => {
  await openClub(page, 1);
  const bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
  await expect(bell).toBeVisible();

  await bell.click();
  await expect(page.getByRole('region', { name: 'Notifications' }).getByRole('link')).toHaveText(
    'Ranked Pilot mentioned you in a comment'
  );
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /unread/ })).toHaveCount(0);
});
