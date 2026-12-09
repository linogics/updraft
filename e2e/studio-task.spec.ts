import { expect, openDemoStudio, showOnly2D, test } from './fixtures';

test('a task file is loaded into the studio, listed and removed', async ({ page }) => {
  // Opening the demo studio and reloading it can take most of the default budget while the viewer starts.
  test.slow();
  await openDemoStudio(page);
  await showOnly2D(page);
  const region = page.getByRole('region', { name: 'Task', exact: true });
  await region.getByRole('button', { name: 'Task', exact: true }).click();
  await region.locator('input[accept=".xctsk"]').setInputFiles('e2e/data/task.xctsk');

  const points = region.getByRole('listitem');
  await expect(points).toHaveCount(4);
  await expect(points.nth(0)).toContainText('Launch');
  await expect(points.nth(1)).toContainText('Start (SSS)');
  await expect(points.nth(3)).toContainText('Goal');
  await expect(region.getByText('Optimised distance').locator('+ dd')).toHaveText(/^40\.\d km$/);
  await expect(region.getByText('11:00:00')).toBeVisible();
  await expect(region.getByText('19:00:00')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Task', exact: true }).getByRole('listitem')).toHaveCount(4);

  await region.getByRole('button', { name: 'Remove task' }).click();
  await expect(region.getByRole('button', { name: 'Paste QR text' })).toBeVisible();
});

test('a pilot who flies the task is scored in the results table', async ({ page }) => {
  await openDemoStudio(page);
  const region = page.getByRole('region', { name: 'Task', exact: true });
  await region.getByRole('button', { name: 'Task', exact: true }).click();
  await region.locator('input[accept=".xctsk"]').setInputFiles('e2e/data/task.xctsk');

  await page.getByRole('button', { name: 'Add pilot' }).click();
  const picker = page.getByRole('dialog', { name: 'Add pilots' });
  await picker.locator('input[type=file]').setInputFiles('e2e/data/task-flight.igc');
  await picker.getByRole('button', { name: 'Add (1)' }).click();
  await expect(picker).toBeHidden();

  const table = region.getByRole('table', { name: 'Task results' });
  const row = table.getByRole('row', { name: /Task Pilot/ });
  await expect(row).toBeVisible();
  await expect(row.getByRole('cell').nth(0)).toHaveText('1');
  // The start is entered after the 11:00 gate, the goal line is crossed.
  await expect(row.getByRole('cell').nth(1)).toHaveText(/^11:0\d:\d\d$/);
  await expect(row.getByRole('cell').nth(4)).toHaveText('Yes');
  await expect(row.getByRole('cell').nth(3)).toHaveText(/^40\.\d km$/);

  await row.getByRole('button', { name: /Task Pilot/ }).click();
  await expect(row).toHaveClass(/selected/);

  // GAP points: the total is shown, and a longer nominal distance devalues the day.
  const total = row.getByRole('cell').nth(8);
  await expect(total).toHaveText(/^\d+\.\d$/);
  const before = Number((await total.textContent()) ?? 0);
  expect(before).toBeGreaterThan(0);

  await region.getByText('Scoring (GAP)').click();
  const nominal = region.getByLabel('Nominal distance (km)');
  await nominal.fill('400');
  await nominal.press('Tab');
  await expect(total).not.toHaveText(String(before.toFixed(1)));
  expect(Number((await total.textContent()) ?? 0)).toBeLessThan(before);

  await region.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(total).toHaveText(before.toFixed(1));
});

test('the leaderboard shows the pilot on the task at the playback time', async ({ page }) => {
  await openDemoStudio(page);
  const region = page.getByRole('region', { name: 'Task', exact: true });
  await region.getByRole('button', { name: 'Task', exact: true }).click();
  await region.locator('input[accept=".xctsk"]').setInputFiles('e2e/data/task.xctsk');

  await page.getByRole('button', { name: 'Add pilot' }).click();
  const picker = page.getByRole('dialog', { name: 'Add pilots' });
  await picker.locator('input[type=file]').setInputFiles('e2e/data/task-flight.igc');
  await picker.getByRole('button', { name: 'Add (1)' }).click();
  await expect(picker).toBeHidden();

  const table = page.getByRole('table', { name: 'Leaderboard at the playback time' });
  const row = table.getByRole('row', { name: /Task Pilot/ });
  const slider = page.getByRole('slider', { name: 'Playback position' });
  // The studio also spans the demo flights, days after this one, so seek by minutes from the start of the clock.
  const seek = (minutes: number) =>
    slider.evaluate((el, ms) => {
      const input = el as HTMLInputElement;
      input.value = String(Math.min(Number(input.max), Number(input.min) + ms));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, minutes * 60_000);

  await seek(120);
  await expect(row.getByRole('cell').nth(1)).toHaveText('Goal');
  await expect(row.getByRole('cell').nth(4)).toHaveText(/^0 m$|^0\.0+ km$/);

  await seek(35);
  const status = row.getByRole('cell').nth(1);
  await expect(status).toHaveText('Racing');
  await expect(row.getByRole('cell').nth(2)).not.toHaveText('–');
  await expect(row.getByRole('cell').nth(4)).toHaveText(/\d km$/);
});
