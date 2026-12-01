import { expect, openDemoStudio, test } from './fixtures';

test.use({ viewport: { width: 375, height: 740 } });

const noHorizontalScroll = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const path of ['/', '/club', '/convert', '/plan']) {
  test(`${path} has no horizontal scroll on a phone`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('.topbar:visible')).toBeVisible();
    expect(await noHorizontalScroll(page)).toBe(true);
  });
}

test('studio has no horizontal scroll on a phone', async ({ page }) => {
  await openDemoStudio(page);
  expect(await noHorizontalScroll(page)).toBe(true);
});

test('the top bar title never sits under the buttons', async ({ page }) => {
  await page.goto('/plan');
  const bar = page.locator('.topbar:visible');
  const start = await bar.locator('.start').boundingBox();
  const end = await bar.locator('.end').boundingBox();
  expect(start && end && (start.y + start.height <= end.y || start.x + start.width <= end.x)).toBe(true);
});
