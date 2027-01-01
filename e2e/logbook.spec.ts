import { readFile } from 'node:fs/promises';

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

test('panels move between columns, persist and reset', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('group', { name: 'main column' });
  const side = page.getByRole('group', { name: 'side column' });
  const upload = (col: typeof main) => col.getByRole('region', { name: 'Upload' });

  await expect(page.getByRole('button', { name: 'Sync', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(upload(main)).toBeVisible();

  await page.getByRole('button', { name: 'Upload panel actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to side column' }).click();
  await expect(upload(side)).toBeVisible();

  await page.reload();
  await expect(upload(side)).toBeVisible();

  const actions = page.getByRole('button', { name: 'Upload panel actions' });
  await actions.click();
  // The popup lays out after it opens, so click its item only once it is open.
  await expect(actions).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('menuitem', { name: 'Reset layout' }).click();
  await expect(upload(main)).toBeVisible();
});

test('the logbook top bar shows the title and a language menu', async ({ page }) => {
  await page.goto('/');
  const bar = page.locator('header.top');
  await expect(bar.getByText('Logbook')).toBeVisible();
  await bar.getByRole('button', { name: 'Help' }).click();
  await expect(bar.getByText('Close the filter panel')).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Full help' })).toHaveAttribute('target', '_blank');
  await page.keyboard.press('Escape');
  await bar.getByRole('button', { name: 'Language' }).click();
  await expect(page.getByRole('button', { name: 'Deutsch' })).toBeVisible();
});

test('edit track saves the trimmed track as a new flight', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  // An import opens the studio. The flight stays in the logbook.
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const rows = page.getByRole('button', { name: /^Actions for/ });
  await expect(rows).toHaveCount(1);

  await rows.click();
  await page.getByRole('menuitem', { name: /^Edit track of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit track' });
  await expect(dialog.getByRole('slider', { name: 'Start of flight' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Remove spikes' }).click();
  await expect(dialog.getByRole('status')).toContainText('Fixes removed');
  await dialog.getByRole('slider', { name: 'Start of flight' }).press('ArrowRight');
  await dialog.getByRole('button', { name: /^Save as new flights/ }).click();

  await expect(dialog).toBeHidden();
  await expect(rows).toHaveCount(2);
});

test('edit track merges two flights and saves a new one', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  // The import bar replaces the big drop zone once the flights are read.
  await expect(page.getByRole('button', { name: 'Add files' })).toBeVisible();
  // A second flight with the first 200 fixes only, so the import does not skip it as a duplicate.
  const igc = await readFile('e2e/data/task-flight.igc', 'utf8');
  let fixes = 0;
  const short = igc
    .split('\n')
    .filter((l) => !l.startsWith('B') || ++fixes <= 200)
    .join('\n')
    .replace('Task Pilot', 'Other Pilot');
  await input.setInputFiles({ name: 'second.igc', mimeType: 'text/plain', buffer: Buffer.from(short) });
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const rows = page.getByRole('button', { name: /^Actions for/ });
  await expect(rows).toHaveCount(2);

  await rows.first().click();
  await page.getByRole('menuitem', { name: /^Edit track of/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit track' });
  await dialog.getByRole('combobox', { name: 'Merge with…' }).selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Merged flights' })).toBeVisible();
  await expect(dialog.getByText('A merged flight has another pilot.')).toBeVisible();

  await dialog.getByRole('button', { name: /^Save as new flights/ }).click();
  await expect(dialog).toBeHidden();
  await expect(rows).toHaveCount(3);
});

test('the logbook search narrows the figures and the address keeps it', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const flights = page.locator('dl.readouts div', { hasText: 'flights' }).locator('dd');
  await expect(flights).toHaveText('1');

  await page.getByRole('searchbox', { name: 'Search' }).fill('no such site');
  await expect(flights).toHaveText('0');
  await expect(page.getByText('No flights match the filters.')).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\?q=no\+such\+site/);
  await expect(page.getByRole('searchbox', { name: 'Search' })).toHaveValue('no such site');
  await page.getByRole('button', { name: 'Remove filter Search: no such site' }).click();
  await expect(flights).toHaveText('1');
});

test('a tag added in the row edit shows on the flight and filters the logbook', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const flights = page.locator('dl.readouts div', { hasText: 'flights' }).locator('dd');
  await expect(flights).toHaveText('1');

  await page
    .getByRole('button', { name: /^Actions for/ })
    .first()
    .click();
  await page.getByRole('menuitem', { name: /^Edit Task/ }).click();
  const input = page.getByRole('combobox', { name: 'Tags' });
  await input.fill('Tandem');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove tag Tandem' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.tagchip', { hasText: 'Tandem' })).toBeVisible();

  await page.goto('/?tag=tandem');
  await expect(flights).toHaveText('1');
  await page.goto('/?tag=training');
  await expect(flights).toHaveText('0');
});

test('demo flights show a toast and one action removes only them', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'load demo flights' }).click();
  await expect(page.getByText('Loaded 2 demo flights.')).toBeVisible();
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');

  // With flights listed, the upload panel is a compact bar and Achievements says why it is empty.
  await expect(page.getByRole('button', { name: 'Add files' })).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const rows = page.getByRole('button', { name: /^Actions for/ });
  await expect(rows).toHaveCount(3);

  await page.getByRole('button', { name: 'Remove demo flights' }).click();
  await expect(page.getByText('Removed 2 demo flights.')).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Remove demo flights' })).toHaveCount(0);
});

test('the filter panel closes on Escape and number fields show a placeholder', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Filters', exact: false }).click();
  const km = page.getByLabel('Minimum track length (km)');
  await expect(km).toHaveAttribute('placeholder', 'any');
  await expect(km).toHaveValue('');

  await page.keyboard.press('Escape');
  await expect(km).toBeHidden();
});

const day = Date.UTC(2025, 5, 1);
const fixes = Array.from({ length: 30 }, (_, i) => ({
  t: day + i * 10_000,
  lat: 47 + i * 0.0005,
  lon: 8 + i * 0.0005,
  alt: 1000 + i * 5
}));
const flight = (id: string, pilot: string) => ({
  id,
  sourceName: `${id}.igc`,
  pilot,
  glider: 'G',
  site: 'S',
  date: '2025-06-01',
  fixes
});

async function restore(page: Page, flights: ReturnType<typeof flight>[], mode: RegExp) {
  const backup = { app: 'updraft', version: 1, exportedAt: '', flights, manual: [], cameraPaths: [], prefs: {} };
  const toggle = page.getByRole('button', { name: 'Backup', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await page
    .getByText('Import backup')
    .locator('..')
    .locator('input[type=file]')
    .setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByRole('button', { name: mode }).click();
}

test('deleting a flight can be undone, and runs after the toast ends', async ({ page }) => {
  await page.goto('/');
  await restore(page, [flight('a', 'Pilot Undo'), flight('b', 'Pilot Gone')], /^Merge with this browser/);
  await page.reload();
  const row = (name: string) => page.getByRole('checkbox', { name: new RegExp(`^Select ${name}`) });
  await expect(row('Pilot Undo')).toBeVisible();

  await page.getByRole('button', { name: /^Actions for Pilot Undo/ }).click();
  await page.getByRole('menuitem', { name: /^Delete Pilot Undo/ }).click();
  await expect(row('Pilot Undo')).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(row('Pilot Undo')).toBeVisible();

  await page.getByRole('button', { name: /^Actions for Pilot Gone/ }).click();
  await page.getByRole('menuitem', { name: /^Delete Pilot Gone/ }).click();
  await expect(row('Pilot Gone')).toHaveCount(0);
  // The delete runs when the toast ends.
  await expect(page.getByRole('status').getByRole('button', { name: 'Undo' })).toBeHidden({ timeout: 12_000 });
  await page.reload();
  await expect(row('Pilot Undo')).toBeVisible();
  await expect(row('Pilot Gone')).toHaveCount(0);
});

test('replace asks with the counts and offers an export first', async ({ page }) => {
  await page.goto('/');
  await restore(page, [flight('a', 'Pilot One'), flight('b', 'Pilot Two')], /^Merge with this browser/);
  await page.reload();

  await restore(page, [flight('c', 'Pilot Three')], /^Replace everything/);
  const dialog = page.getByRole('dialog', { name: 'Replace flights?' });
  await expect(dialog).toContainText('Replace 2 flights on this device with the 1 in the backup?');

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export backup first' }).click();
  await download;
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByText(/Restored 1 flights/)).toBeVisible();
});

test('an unknown page shows a themed 404 with a way back', async ({ page }) => {
  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to logbook' }).click();
  await expect(page).toHaveURL('/');
});

test('a glider profile with a polar saves and survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Gliders', exact: true }).click();
  await page.getByRole('button', { name: 'Add glider' }).click();
  const form = page.locator('form').filter({ hasText: 'Best glide ratio' });
  await form.getByRole('combobox', { name: /Name/ }).fill('Alpha');
  const nums = form.getByRole('spinbutton');
  for (const [i, v] of ['32', '1', '38', '9', '55'].entries()) await nums.nth(i).fill(v);
  await expect(form.getByRole('img', { name: /polar/i })).toBeVisible();
  await form.getByRole('button', { name: 'Save' }).click();

  const list = page.getByRole('list', { name: 'Gliders' });
  await expect(list.getByText('Alpha')).toBeVisible();
  // The panel stays open across the reload.
  await page.reload();
  await expect(page.getByRole('list', { name: 'Gliders' }).getByText('Alpha')).toBeVisible();
});

test('a glider profile keeps its wing pattern and shows the preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Gliders', exact: true }).click();
  await page.getByRole('button', { name: 'Add glider' }).click();
  const form = page.locator('form').filter({ hasText: 'Best glide ratio' });
  await form.getByRole('combobox', { name: /Name/ }).fill('Striped');
  await form.getByLabel('Pattern').selectOption('stripes');
  await expect(form.getByRole('img', { name: /Wing preview/ })).toBeVisible();
  await form.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Edit Striped' }).click();
  await expect(page.locator('form').getByLabel('Pattern')).toHaveValue('stripes');
});

test('the coach panel stays folded, reads a track and filters by day', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const coach = page.getByRole('region', { name: 'Coach' });

  await expect(coach.getByText('does not replace a flight instructor')).toBeVisible();
  await expect(coach.locator('details[open]')).toHaveCount(0);

  await coach.getByText('Thermalling profile').click();
  await expect(coach.getByText(/Circles: \d+, flights: 1|No full circles/)).toBeVisible();

  // Terrain tiles are blocked here, so the ground rules say that they are missing.
  await coach.getByText('Advice', { exact: true }).click();
  await expect(coach.getByText('Flights without ground heights: 1')).toBeVisible();

  await coach.getByText('Time budget').click();
  await expect(coach.getByText('Gliding', { exact: true })).toBeVisible();

  await coach.getByText('Flying calendar').click();
  await coach.locator('button[data-date]').first().click();
  await expect(page.getByRole('button', { name: /^Remove filter From/ })).toBeVisible();
  await expect(coach.locator('button[data-date][aria-pressed=true]')).toHaveCount(1);
});

test('a glider check that is due shows on the logbook with the panel closed', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('button', { name: 'Gliders', exact: true });
  await panel.click();
  await page.getByRole('button', { name: 'Add glider' }).click();
  const form = page.locator('form').filter({ hasText: 'Best glide ratio' });
  await form.getByRole('combobox', { name: /Name/ }).fill('Checked');
  await form.getByLabel('Next check due').fill('2020-01-31');
  await form.getByRole('button', { name: 'Save' }).click();
  await panel.click();
  await page.reload();
  await expect(page.getByText('The check of Checked was due on Jan 31, 2020.')).toBeVisible();

  // An empty date takes the notice away.
  await panel.click();
  await page.getByRole('button', { name: 'Edit Checked' }).click();
  await form.getByLabel('Next check due').fill('');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The check of Checked was due')).toBeHidden();
});

test('only the pages of the main layout reserve room for the scrollbar', async ({ page }) => {
  const gutter = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter);
  await page.goto('/');
  await expect.poll(gutter).toBe('stable');
  await page.getByRole('navigation').getByRole('link', { name: 'Plan', exact: true }).click();
  await page.waitForURL(/\/plan/);
  await expect.poll(gutter).toBe('auto');
});
