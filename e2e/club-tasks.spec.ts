import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { EMAIL, mockServer, PASSWORD, SERVER, taskFake } from './server';

const OWNER = { club1: { name: 'Annecy club', members: ['account-a', 'account-b'] } };
const MEMBER = { club1: { name: 'Annecy club', members: ['account-b', 'account-a'] } };

/** A day relative to today as `YYYY-MM-DD`, in the zone of the browser, which is the one of the test. */
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('sv');
};

const data = new TextEncoder().encode(
  JSON.stringify({
    points: [
      { lat: 46, lon: 8 },
      { lat: 46.1, lon: 8.1 }
    ],
    task: { sss: null, goal: { type: 'cylinder', deadline: null } },
    speed: 30,
    league: 'XContest'
  })
);
const task = (id: string, first: number, last: number) => ({
  clubId: 'club1',
  id,
  name: id,
  data,
  firstDay: day(first),
  lastDay: day(last)
});

async function openClub(page: Page, view: 'Tasks' | 'Routes') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(/^Signed in as/)).toBeVisible();
  await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name: /^Club/ }).click();
  await page.getByRole('button', { name: view, exact: true }).click();
}

const rowOf = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Tasks' }).locator(':scope > li').filter({ hasText: name });

test('a route that cannot be scored makes no task', async ({ page }) => {
  const fake = taskFake();
  const route = JSON.parse(new TextDecoder().decode(data)) as { points: object[] };
  route.points[1] = { ...route.points[1], type: 'takeoff' };
  const broken = new TextEncoder().encode(JSON.stringify(route));
  fake.routes.push({ clubId: 'club1', id: 'r1', name: 'Ridge', data });
  fake.routes.push({ clubId: 'club1', id: 'r2', name: 'Lake', data: broken });
  await mockServer(page, { clubs: OWNER, fake: fake.fake });
  await openClub(page, 'Routes');

  await expect(page.getByRole('button', { name: 'Use Ridge as task' })).toBeVisible();
  await expect(page.getByText('Lake', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use Lake as task' })).toHaveCount(0);
});

test('an admin makes a task from a route', async ({ page }) => {
  const fake = taskFake({ lost: 1 });
  fake.routes.push({ clubId: 'club1', id: 'r1', name: 'Ridge', data });
  await mockServer(page, { clubs: OWNER, fake: fake.fake });
  await openClub(page, 'Routes');

  const use = page.getByRole('button', { name: 'Use Ridge as task' });
  await use.click();
  const first = page.getByLabel('First day');
  const last = page.getByLabel('Last day');
  await expect(first).toBeFocused();
  await expect(first).toHaveValue(day(0));
  await expect(last).toHaveValue(day(6));

  const create = page.getByRole('button', { name: 'Create task' });
  await last.fill(day(-1));
  await create.click();
  await expect(page.getByText('The last day must not be before the first day.')).toBeVisible();
  await expect(last).toBeFocused();
  await last.fill(day(31));
  await create.click();
  await expect(page.getByText('A task lasts at most 31 days.')).toBeVisible();
  expect(fake.created).toEqual([]);

  // The answer of the first try is lost, the second one must not make another task.
  await last.fill(day(6));
  await create.click();
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
  await create.click();
  await expect(page.getByRole('status').filter({ hasText: 'Task created.' })).toBeVisible();
  await expect(use).toBeFocused();
  await expect(first).toHaveCount(0);
  expect(fake.created).toHaveLength(2);
  expect(fake.created[1]).toBe(fake.created[0]);
  expect(fake.tasks).toMatchObject([{ name: 'Ridge', firstDay: day(0), lastDay: day(6) }]);

  await page.getByRole('button', { name: 'Tasks', exact: true }).click();
  await expect(rowOf(page, 'Ridge')).toContainText('Running');
  await expect(rowOf(page, 'Ridge')).toContainText('Points: 2');
  await expect(rowOf(page, 'Ridge')).toContainText('km');
});

test('shows results, opens a task in the planner and deletes after a confirm', async ({ page }) => {
  const fake = taskFake();
  fake.tasks.push(task('Week', -1, 5), task('Empty', -9, -3), task('Later', 3, 9));
  fake.results.Week = [
    {
      rank: 1,
      pilot: { id: 'account-b', name: 'Goal Pilot' },
      key: 'k1',
      inGoal: true,
      distanceKm: 13.6,
      timeMs: 3_723_000n
    },
    { rank: 2, pilot: { id: 'account-a', name: 'Short Pilot' }, key: 'k2', inGoal: false, distanceKm: 4.2 }
  ];
  await mockServer(page, { clubs: OWNER, fake: fake.fake });
  await openClub(page, 'Tasks');

  // The latest task that has begun shows its results.
  const rows = rowOf(page, 'Week').getByRole('row');
  await expect(rows.nth(1)).toContainText('1');
  await expect(rows.nth(1)).toContainText('1:02:03');
  await expect(rows.nth(2)).toContainText('4.2 km');
  await expect(rows.nth(2)).toContainText('You');
  await expect(rows.getByRole('link', { name: 'Open the flight of Goal Pilot in the studio' })).toHaveAttribute(
    'href',
    '/studio?club=club1&key=k1'
  );
  await expect(rowOf(page, 'Later')).toContainText('Not begun');
  await expect(rowOf(page, 'Empty')).toContainText('Over');
  await rowOf(page, 'Empty').getByText('Results', { exact: true }).click();
  await expect(rowOf(page, 'Empty').getByText('Nobody has flown this task yet.')).toBeVisible();

  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: 'Delete Later' }).click();
  await expect(rowOf(page, 'Later')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Delete Later' }).click();
  await expect(rowOf(page, 'Later')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open Week in planner' })).toBeFocused();

  await page.getByRole('button', { name: 'Open Week in planner' }).click();
  await expect(page).toHaveURL(/\/plan\?r=46\.00000/);
});

test('a task is over when the page comes back the next day', async ({ page }) => {
  const fake = taskFake();
  fake.tasks.push(task('Today', 0, 0));
  await mockServer(page, { clubs: MEMBER, fake: fake.fake });
  await openClub(page, 'Tasks');
  await expect(rowOf(page, 'Today')).toContainText('Running');

  await page.clock.setFixedTime(Date.now() + 86_400_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(rowOf(page, 'Today')).toContainText('Over');
});

test('loads more tasks and takes the focus there, a member only reads', async ({ page }) => {
  const fake = taskFake({ pageSize: 1 });
  fake.tasks.push(task('New', 0, 1), { ...task('Old', -9, -8), data: new TextEncoder().encode('{}') });
  fake.routes.push({ clubId: 'club1', id: 'r1', name: 'Ridge', data });
  await mockServer(page, { clubs: MEMBER, fake: fake.fake });
  await openClub(page, 'Tasks');

  await expect(rowOf(page, 'New')).toBeVisible();
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(rowOf(page, 'Old')).toContainText('This task is broken and cannot be opened.');
  await expect(rowOf(page, 'Old').locator('summary')).toBeFocused();
  await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Routes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open Ridge in planner' })).toBeVisible();
  await expect(page.getByRole('button', { name: /as task$/ })).toHaveCount(0);
});

test('offers no tasks without the feature', async ({ page }) => {
  const fake = taskFake();
  fake.routes.push({ clubId: 'club1', id: 'r1', name: 'Ridge', data });
  await mockServer(page, {
    clubs: OWNER,
    fake: { ...fake.fake, features: fake.fake.features.slice(0, 1) }
  });
  await openClub(page, 'Routes');

  await expect(page.getByRole('button', { name: 'Open Ridge in planner' })).toBeVisible();
  await expect(page.getByRole('button', { name: /as task$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tasks', exact: true })).toHaveCount(0);
});
