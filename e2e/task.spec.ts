import { readFileSync } from 'node:fs';

import { expect, test } from './fixtures';

test('an xctsk file is imported, edited and exported without loss', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Task', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Task', exact: true });
  await panel.locator('input[accept=".xctsk"]').setInputFiles('e2e/data/task.xctsk');

  const names = panel.getByRole('textbox', { name: 'Name' });
  await expect(names).toHaveCount(4);
  await expect(names.nth(0)).toHaveValue('Launch');
  await expect(names.nth(3)).toHaveValue('Landing');
  await expect(panel.getByRole('combobox', { name: 'Type' }).nth(1)).toHaveValue('sss');

  const radii = panel.getByRole('spinbutton', { name: 'Radius (m)' });
  await expect(radii.nth(1)).toHaveValue('3000');
  await radii.nth(2).fill('750');
  await radii.nth(2).blur();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const path = await (await download).path();
  const out = JSON.parse(readFileSync(path, 'utf8')) as {
    turnpoints: { type?: string; radius: number; waypoint: { name: string } }[];
    sss: { type: string; timeGates: string[] };
    goal: { type: string; deadline: string };
  };
  expect(out.turnpoints.map((t) => [t.type, t.radius, t.waypoint.name])).toEqual([
    ['TAKEOFF', 1000, 'Launch'],
    ['SSS', 3000, 'Start'],
    [undefined, 750, 'Pass'],
    [undefined, 500, 'Landing']
  ]);
  expect(out.sss).toMatchObject({ type: 'RACE', timeGates: ['11:00:00Z'] });
  expect(out.goal).toEqual({ type: 'LINE', deadline: '19:00:00Z' });
});

test('a pasted XCTrack QR text is imported', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Task', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Task', exact: true });
  await panel.getByRole('button', { name: 'Paste QR text' }).click();

  const dialog = page.getByRole('dialog', { name: 'Paste XCTrack QR text' });
  await dialog.getByRole('textbox').fill(readFileSync('e2e/data/task-qr.txt', 'utf8'));
  await dialog.getByRole('button', { name: 'Import' }).click();

  await expect(dialog).toBeHidden();
  const names = panel.getByRole('textbox', { name: 'Name' });
  await expect(names).toHaveCount(3);
  await expect(names.nth(0)).toHaveValue('Launch');
  await expect(names.nth(2)).toHaveValue('Landing');
  await expect(panel.getByRole('combobox', { name: 'Type' }).nth(1)).toHaveValue('sss');
});

test('the task is shown as a QR code', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Task', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Task', exact: true });
  await panel.locator('input[accept=".xctsk"]').setInputFiles('e2e/data/task.xctsk');
  await expect(panel.getByRole('textbox', { name: 'Name' })).toHaveCount(4);

  await page.getByRole('button', { name: 'XCTrack QR code' }).click();
  const dialog = page.getByRole('dialog', { name: 'XCTrack QR code' });
  await expect(dialog.locator('canvas')).toBeVisible();
  await expect(dialog).toContainText('4 turnpoints');

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  expect((await download).suggestedFilename()).toMatch(/^updraft-task-\d{4}-\d{2}-\d{2}\.png$/);
});
