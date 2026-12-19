import { readFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import { AccountService } from '../src/lib/sync/gen/updraft/v1alpha1/account_pb';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER } from './server';

/** Adds one flight, connects and signs in. Returns the Sync panel. */
async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add flight without a track' }).click();
  await page.getByLabel('Pilot').fill('Account Pilot');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Account Pilot', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
  return sync;
}

test('exports the account data as a backup file', async ({ page }) => {
  const server = await mockServer(page);
  const sync = await signIn(page);
  await expect.poll(async () => (await server.feed('flights')).length).toBe(1);

  const download = page.waitForEvent('download');
  await sync.getByRole('button', { name: 'Export account data' }).click();
  const file = await (await download).path();

  const backup = JSON.parse(await readFile(file, 'utf8')) as unknown;
  expect(backup).toMatchObject({ app: 'updraft', flights: [], manual: [{ pilot: 'Account Pilot' }] });
  await expect(sync.getByRole('status').filter({ hasText: 'Account data saved.' })).toBeVisible();
});

test('shows the usage when the server announces it', async ({ page }) => {
  await mockServer(page, {
    fake: {
      features: [Feature.USAGE],
      routes: (router) =>
        router.rpc(AccountService.method.getUsage, () => ({
          storageBytes: 2_000_000n,
          storageLimitBytes: 10n * 1_048_576n,
          flights: 1n,
          flightsLimit: 50n
        }))
    }
  });
  const sync = await signIn(page);

  await expect(sync.getByText('Flights: 1 of 50')).toBeVisible();
  await expect(sync.getByText(/^Storage: \d+\.\d MB of 10\.0 MB$/)).toBeVisible();
});

test('hides the usage when the server does not announce it', async ({ page }) => {
  await mockServer(page);
  const sync = await signIn(page);

  await expect(sync.getByRole('button', { name: 'Sync now' })).toBeVisible();
  await expect(sync.getByText(/^Flights: /)).toHaveCount(0);
});

test('deletes the account only with the right email', async ({ page }) => {
  const server = await mockServer(page);
  const sync = await signIn(page);
  await expect.poll(async () => (await server.feed('flights')).length).toBe(1);

  await sync.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete account?' });
  await dialog.getByLabel('Your email').fill('someone-else@test.local');
  await dialog.getByLabel('Your password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();
  await expect(server.feed('flights')).resolves.toHaveLength(1);

  await dialog.getByLabel('Your email').fill(EMAIL);
  await dialog.getByRole('button', { name: 'Delete account' }).click();

  await expect(dialog).toBeHidden();
  await expect(sync.getByLabel('Email or username')).toBeVisible();
  // The server revoked the token and dropped the data.
  await expect(server.feed('flights')).rejects.toThrow();
  // The records of this device stay.
  await expect(page.getByRole('cell', { name: 'Account Pilot', exact: true })).toBeVisible();
});
