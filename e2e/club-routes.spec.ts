import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, routeFake, SERVER } from './server';

const ONE = { club1: { name: 'Annecy club', members: ['account-a', 'account-b'] } };
const TWO = { ...ONE, club2: { name: 'Fiesch club', members: ['account-a'] } };

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
}

const panel = (page: Page) => page.getByRole('region', { name: 'Saved plans', exact: true });

/** Plans a route of two points and saves it under `name`. */
async function savePlan(page: Page, name: string) {
  await page.goto('/plan?r=46.00000,8.00000,1000,sss,Start~46.10000,8.10000');
  await panel(page).getByLabel('Name').fill(name);
  await panel(page).getByLabel('Note').fill('my secret note');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel(page).getByRole('button', { name: `Open ${name}` })).toBeVisible();
}

async function openRoutes(page: Page) {
  await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name: /^Club/ }).click();
  await page.getByRole('button', { name: 'Routes', exact: true }).click();
}

const decode = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as Record<string, unknown>;

test('shares a saved plan and opens it as a draft', async ({ page }) => {
  const { fake, routes } = routeFake();
  await mockServer(page, { clubs: ONE, fake });
  await signIn(page);
  await savePlan(page, 'Ridge run');

  // Unsaved changes are not shared, the club gets the saved plan.
  const share = panel(page).getByRole('button', { name: 'Share with club' });
  await panel(page).getByLabel('Name').fill('Ridge run 2');
  await expect(share).toBeDisabled();
  await expect(panel(page).getByText('Save the changes to share them.')).toBeVisible();
  await panel(page).getByLabel('Name').fill('Ridge run');
  await expect(panel(page).getByLabel('Club')).toHaveCount(0);
  await share.click();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Shared with Annecy club.' })).toBeVisible();
  expect(routes).toHaveLength(1);
  expect(Object.keys(decode(routes[0].data))).toEqual(['points', 'task', 'speed', 'league']);

  await openRoutes(page);
  const row = page.getByRole('listitem').filter({ hasText: 'Ridge run' });
  await expect(row).toContainText(NAME);
  await expect(row).toContainText('Points: 2');
  await expect(row).toContainText('km');
  await row.getByRole('button', { name: 'Open Ridge run in planner' }).click();

  await expect(page).toHaveURL(/\/plan\?r=46\.00000/);
  expect(new URL(page.url()).searchParams.has('plan')).toBe(false);
  await expect(panel(page).getByLabel('Name')).toHaveValue('Ridge run');
  await expect(panel(page).getByLabel('Note')).toHaveValue('');
  // The saved plan is still the only one and was not touched.
  await expect(panel(page).getByRole('button', { name: 'Open Ridge run' })).toHaveCount(1);
});

test('leaving a changed plan for the club asks first', async ({ page }) => {
  await mockServer(page, { clubs: ONE, fake: routeFake().fake });
  await signIn(page);
  await savePlan(page, 'Ridge run');
  await panel(page).getByLabel('Name').fill('Changed');

  let asked = '';
  page.once('dialog', (d) => ((asked = d.message()), void d.dismiss()));
  await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name: /^Club/ }).click();
  await expect.poll(() => asked).toBe('Discard the unsaved changes?');
  await expect(panel(page).getByLabel('Name')).toHaveValue('Changed');
});

test('picks the club, deletes after a confirm and refuses a broken route', async ({ page }) => {
  const { fake, routes } = routeFake();
  routes.push({ clubId: 'club1', id: 'bad', name: '<img src=x onerror=alert(1)>', data: new Uint8Array([123]) });
  await mockServer(page, { clubs: TWO, fake });
  await signIn(page);
  await savePlan(page, 'Ridge run');
  await panel(page).getByLabel('Club').selectOption({ label: 'Fiesch club' });
  await panel(page).getByRole('button', { name: 'Share with club' }).click();
  await expect(panel(page).getByText('Shared with Fiesch club.')).toBeVisible();

  await openRoutes(page);
  const broken = page.getByRole('listitem').filter({ hasText: '<img src=x' });
  await expect(broken).toContainText('This route is broken and cannot be opened.');
  await expect(broken.getByRole('button', { name: /in planner/ })).toHaveCount(0);

  await page.getByLabel('Club', { exact: true }).selectOption({ label: 'Fiesch club' });
  const row = page.getByRole('listitem').filter({ hasText: 'Ridge run' });
  page.once('dialog', (d) => void d.dismiss());
  await row.getByRole('button', { name: 'Delete Ridge run' }).click();
  await expect(row).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await row.getByRole('button', { name: 'Delete Ridge run' }).click();
  await expect(page.getByText('No shared routes yet.')).toBeVisible();
  expect(routes.map((r) => r.id)).toEqual(['bad']);
});

test('offers no sharing without the feature', async ({ page }) => {
  await mockServer(page, { clubs: ONE });
  await signIn(page);
  await savePlan(page, 'Ridge run');
  await expect(panel(page).getByRole('button', { name: 'Share with club' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name: /^Club/ }).click();
  await expect(page.getByRole('button', { name: 'Rankings' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Routes', exact: true })).toHaveCount(0);
});

/** A route of two points, as another member shared it. */
const stored = (id: string, more: { canDelete?: false } = {}) => ({
  clubId: 'club1',
  id,
  name: id,
  data: new TextEncoder().encode(
    JSON.stringify({
      points: [
        { lat: 46, lon: 8 },
        { lat: 46.1, lon: 8.1 }
      ],
      task: { sss: null, goal: { type: 'cylinder', deadline: null } },
      speed: 30,
      league: 'XContest'
    })
  ),
  ...more
});

const rowOf = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const openButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `Open ${name} in planner`, exact: true });

test('shows that the routes load, and Delete only where the pilot may', async ({ page }) => {
  const { fake, routes } = routeFake();
  routes.push(stored('Ridge', { canDelete: false }));
  await mockServer(page, { clubs: ONE, fake });
  let answer = () => {};

  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/ListClubRoutes/, async (route) => {
    await held;
    await route.fallback();
  });
  await signIn(page);
  await openRoutes(page);

  const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect(loading).toBeVisible();
  answer();
  await expect(openButton(page, 'Ridge')).toBeVisible();
  await expect(loading).toHaveCount(0);
  await expect(rowOf(page, 'Ridge').getByRole('button', { name: /^Delete/ })).toHaveCount(0);
});

test('keeps the focus in the list after the last page and after a delete', async ({ page }) => {
  const { fake, routes } = routeFake({ pageSize: 2 });
  // Listed newest first, so One is on the second page.
  routes.push(stored('One'), stored('Two'), stored('Three'));
  await mockServer(page, { clubs: ONE, fake });
  await signIn(page);
  await openRoutes(page);
  await expect(rowOf(page, 'One')).toHaveCount(0);

  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(openButton(page, 'One')).toBeFocused();

  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Delete Two' }).click();
  await expect(openButton(page, 'One')).toBeFocused();
  await page.getByRole('button', { name: 'Delete One' }).click();
  await expect(openButton(page, 'Three')).toBeFocused();
  await page.getByRole('button', { name: 'Delete Three' }).click();
  await expect(page.getByRole('list', { name: 'Routes' })).toBeFocused();
});
