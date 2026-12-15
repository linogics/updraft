import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER, TOKEN } from './server';

test('connect, sign in and sync a record to a server', async ({ page }) => {
  const server = await mockServer(page);

  await page.goto('/');
  await page.getByRole('button', { name: 'Add flight without a track' }).click();
  await page.getByLabel('Pilot').fill('Sync Pilot');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Sync Pilot', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();

  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();

  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
  await expect.poll(async () => (await server.feed('flights')).map((i) => i.data?.pilot)).toContain('Sync Pilot');
  const [item] = await server.feed('flights');
  expect(item.data).toMatchObject({ hasTrack: false });
  await expect(sync.getByRole('status')).toContainText('Up to date');

  await sync.getByRole('button', { name: 'Sync now' }).click();
  await expect(sync.getByRole('status')).toContainText('Up to date');
  await expect(sync.getByRole('alert')).toBeEmpty();
});

test('rejects a plain http server that is not local', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill('http://sync.example.com');
  await sync.getByRole('button', { name: 'Connect' }).click();

  await expect(sync.getByText('Enter an https address')).toBeVisible();
});

test('says so when the server does not speak v2', async ({ page }) => {
  await page.route(`${SERVER}/**`, (route) =>
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: JSON.stringify({ version: 1 })
    })
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();

  await expect(sync.getByRole('alert')).toHaveText('Something answered, but it is not an updraft server.');
});

test('explains an address that is no web address or does not answer, and stores neither', async ({ page }) => {
  await page.route('http://localhost:9/**', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });

  await sync.getByLabel('Server address').fill('not an address');
  await sync.getByRole('button', { name: 'Connect' }).click();
  await expect(sync.getByRole('alert')).toHaveText('That is not a web address.');

  await sync.getByLabel('Server address').fill('http://localhost:9');
  await sync.getByRole('button', { name: 'Connect' }).click();
  await expect(sync.getByRole('alert')).toContainText('No updraft server answered at this address.');
  await expect(sync.getByRole('alert')).not.toContainText('Failed to fetch');
  expect(await page.evaluate(() => localStorage.getItem('syncConfig'))).toBeNull();
});

test('creates an account on a server that allows signup', async ({ page }) => {
  await mockServer(page, { signup: { token: TOKEN } });

  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();

  await sync.getByRole('button', { name: 'Create account' }).click();
  await sync.getByLabel('Email', { exact: true }).fill('new-pilot@test.local');
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Create account' }).last().click();

  await expect(sync.getByText('Signed in as Pilot')).toBeVisible();
});

test('solves the proof of work and asks to confirm the email', async ({ page }) => {
  await mockServer(page, { signup: { token: TOKEN }, proofOfWork: 8, emailConfirmation: true });

  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();

  await sync.getByRole('button', { name: 'Create account' }).click();
  await sync.getByLabel('Email', { exact: true }).fill('new-pilot@test.local');
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Create account' }).last().click();

  await expect(sync.getByText('We sent a link to new-pilot@test.local')).toBeVisible();
  await expect(sync.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('is read-only while the server cannot be reached', async ({ page }) => {
  await mockServer(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();

  await page.context().setOffline(true);

  await expect(page.getByText('Offline. The logbook is read-only')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add flight without a track' })).toBeDisabled();

  await page.context().setOffline(false);
  await expect(page.getByRole('button', { name: 'Add flight without a track' })).toBeEnabled();
});

test('asks which copy stays when both sides hold data, and wipes on sign out', async ({ page }) => {
  const server = await mockServer(page);
  await server.me.putItem(
    'flights',
    'server-flight',
    {
      data: {
        date: '2026-07-01',
        pilot: 'Server Pilot',
        sourceName: 'manual',
        hasTrack: false,
        fixCount: 0,
        startTime: 0,
        endTime: 0
      },
      times: { pilot: 1 }
    },
    null
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'Add flight without a track' }).click();
  await page.getByLabel('Pilot').fill('Local Pilot');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Local Pilot', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password').fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();

  const choose = page.getByRole('dialog', { name: 'Data on both sides' });
  await expect(choose).toContainText('This device: 1 flights');
  await expect(choose).toContainText('Uploads 1, deletes 1 on the server.');
  await choose.getByRole('button', { name: 'Keep the server' }).click();

  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Server Pilot', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Local Pilot', exact: true })).toHaveCount(0);

  await sync.getByRole('button', { name: 'Sign out' }).click();
  const out = page.getByRole('dialog', { name: 'Sign out?' });
  await out.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();

  await sync.getByRole('button', { name: 'Sign out' }).click();
  await out.getByRole('button', { name: 'Sign out' }).click();

  await expect(sync.getByLabel('Email or username')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Server Pilot', exact: true })).toHaveCount(0);
  expect((await server.feed('flights')).map((i) => i.id)).toEqual(['server-flight']);
});
