import { readFile } from 'node:fs/promises';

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

  await page.getByRole('button', { name: 'Upload panel actions' }).click();
  await page.getByRole('menuitem', { name: 'Reset layout' }).click();
  await expect(upload(main)).toBeVisible();
});

test('the logbook top bar shows the title and a language menu', async ({ page }) => {
  await page.goto('/');
  const bar = page.locator('header.top');
  await expect(bar.getByText('Logbook')).toBeVisible();
  await expect(bar.getByRole('link', { name: /^Help/ })).toBeVisible();
  await bar.getByRole('button', { name: 'Language' }).click();
  await expect(page.getByRole('button', { name: 'Deutsch' })).toBeVisible();
});

test('edit track saves the trimmed track as a new flight', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').first().setInputFiles('e2e/data/task-flight.igc');
  // An import opens the studio. The flight stays in the logbook.
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
  const edits = page.getByRole('button', { name: /^Edit track of/ });
  await expect(edits).toHaveCount(1);

  await edits.click();
  const dialog = page.getByRole('dialog', { name: 'Edit track' });
  await expect(dialog.getByRole('slider', { name: 'Start of flight' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Remove spikes' }).click();
  await expect(dialog.getByRole('status')).toContainText('Fixes removed');
  await dialog.getByRole('slider', { name: 'Start of flight' }).press('ArrowRight');
  await dialog.getByRole('button', { name: /^Save as new flights/ }).click();

  await expect(dialog).toBeHidden();
  await expect(edits).toHaveCount(2);
});

test('edit track merges two flights and saves a new one', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles('e2e/data/task-flight.igc');
  await page.waitForURL(/\/studio\?/);
  await page.goto('/');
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
  const edits = page.getByRole('button', { name: /^Edit track of/ });
  await expect(edits).toHaveCount(2);

  await edits.first().click();
  const dialog = page.getByRole('dialog', { name: 'Edit track' });
  await dialog.getByRole('combobox', { name: 'Merge with…' }).selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Merged flights' })).toBeVisible();
  await expect(dialog.getByText('A merged flight has another pilot.')).toBeVisible();

  await dialog.getByRole('button', { name: /^Save as new flights/ }).click();
  await expect(dialog).toBeHidden();
  await expect(edits).toHaveCount(3);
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
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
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
