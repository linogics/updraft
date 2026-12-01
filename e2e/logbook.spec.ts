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
