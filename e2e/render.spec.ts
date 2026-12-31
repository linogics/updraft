import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { parseIgc } from '../packages/analysis/src/domain/igc';
import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { expect, openDemoStudio, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER } from './server';

const igc = readFileSync(new URL('data/task-flight.igc', import.meta.url), 'utf8');

/** Opens /render and counts every read and write of the storage of the browser. */
async function openRender(page: Page) {
  await page.addInitScript(() => {
    const used: string[] = [];
    Object.assign(window, { storageUsed: used });
    for (const name of ['getItem', 'setItem', 'removeItem'] as const) {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- applied to its object below
      const real = Storage.prototype[name] as (...args: string[]) => unknown;
      Storage.prototype[name] = function (this: Storage, ...args: string[]) {
        if (this !== window.sessionStorage) used.push(`${name} ${args[0]}`);
        return real.apply(this, args) as never;
      };
    }

    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its object below
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (this: IDBFactory, name: string, version?: number) {
      used.push(`open ${name}`);
      return open.call(this, name, version);
    };
  });
  await page.goto('/render');
  await page.waitForFunction(() => document.documentElement.dataset.render === 'ready');
}

/** Runs one job and collects the progress calls. */
function run(page: Page, job: Record<string, unknown>) {
  return page.evaluate(async (job) => {
    const progress: [number, number][] = [];
    window.updraftRenderProgress = (done, total) => progress.push([done, total]);
    try {
      return { result: await window.updraftRender!(job), progress, error: '' };
    } catch (err) {
      return { result: null, progress, error: err instanceof Error ? err.message : String(err) };
    }
  }, job);
}

const job = (over: Record<string, unknown> = {}) => ({
  flights: [parseIgc(igc, { id: 'task', sourceName: 'task-flight.igc' })],
  scene: 'f=task&camera=follow&map=osm&terrain=none',
  format: 'png',
  width: 320,
  height: 320,
  fps: 1,
  seconds: 3,
  ...over
});

const storageUsed = (page: Page) => page.evaluate(() => (window as unknown as { storageUsed: string[] }).storageUsed);

async function h264(page: Page) {
  return page.evaluate(
    async () =>
      'VideoEncoder' in window &&
      (await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 320, height: 320 })).supported === true
  );
}

test.describe('render page', () => {
  test.describe.configure({ timeout: 120_000 });

  test('rejects a bad job with a clear error', async ({ page }) => {
    await openRender(page);

    expect((await run(page, job({ flights: [] }))).error).toBe('The job has no flights.');
    expect((await run(page, job({ width: 'wide' }))).error).toBe('width must be a finite number.');
  });

  test('rejects when the 3D view loses its context', async ({ page }) => {
    await openRender(page);
    await page.evaluate(() => {
      new MutationObserver((_, observer) => {
        const gl = document.querySelector<HTMLCanvasElement>('main canvas')?.getContext('webgl2');
        if (!gl) return;
        observer.disconnect();
        gl.getExtension('WEBGL_lose_context')!.loseContext();
      }).observe(document, { childList: true, subtree: true });
    });

    expect((await run(page, job())).error).toContain('The 3D view failed');
  });

  test('renders a PNG and stores nothing', async ({ page }) => {
    await openRender(page);
    await expect(page.getByRole('navigation')).toHaveCount(0);

    const download = page.waitForEvent('download');
    const { result, progress, error } = await run(page, job());

    expect(error).toBe('');
    expect(result).toMatchObject({
      type: 'image/png',
      name: expect.stringMatching(/320x320\.png$/) as unknown as string
    });
    expect(result!.size).toBeGreaterThan(1000);
    expect((await download).suggestedFilename()).toBe(result!.name);
    expect(progress).toEqual([[1, 1]]);
    expect(await storageUsed(page)).toEqual([]);
    expect((await run(page, job())).error).toContain('one job');
  });

  test('renders an MP4 of three frames, or says that H.264 is missing', async ({ page }) => {
    await openRender(page);

    const supported = await h264(page);
    test.info().annotations.push({ type: 'h264', description: String(supported) });
    const { result, progress, error } = await run(page, job({ format: 'mp4' }));

    // A browser without the encoder still has to say so.
    // eslint-disable-next-line playwright/no-conditional-in-test
    if (!supported) {
      // eslint-disable-next-line playwright/no-conditional-expect
      expect(error).toContain('cannot encode');
      return;
    }

    expect(error).toBe('');
    expect(result).toMatchObject({ type: 'video/mp4' });
    expect(result!.size).toBeGreaterThan(1000);
    expect(progress).toEqual([
      [1, 3],
      [2, 3],
      [3, 3]
    ]);
    expect(await storageUsed(page)).toEqual([]);
  });
});

test('the video panel renders, and offers the server once the flights are synced', async ({ page }) => {
  // Software GL keeps the main thread busy while the 3D view renders, so every step takes seconds.
  test.setTimeout(240_000);
  const fake = { features: [Feature.RENDER], routes: () => {} };
  const server = await mockServer(page, { fake, webUrl: 'https://club.example/' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();

  await openDemoStudio(page);
  await expect.poll(async () => (await server.feed('flights')).length).toBeGreaterThan(0);
  const exportPanel = page.getByRole('region', { name: 'Export' });
  await exportPanel.getByRole('button', { name: 'Export', exact: true }).click();
  await exportPanel.getByRole('button', { name: 'Export video…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export video' });

  const link = dialog.getByRole('link', { name: 'Render on the server' });
  await expect(link).toHaveAttribute('rel', 'noopener');
  await expect(link).toHaveAttribute(
    'href',
    /^https:\/\/club\.example\/render#scene=f%3D.*&w=1920&h=1080&fps=30&seconds=30$/
  );
  await expect(dialog.getByText('Music is not included')).toBeVisible();

  await dialog.getByLabel('Resolution').selectOption('custom');
  await dialog.getByLabel('Width').fill('320');
  await dialog.getByLabel('Height').fill('320');
  await dialog.getByLabel('Frame rate').fill('1');
  await dialog.getByLabel('Seconds').fill('3');
  const download = page.waitForEvent('download', { timeout: 180_000 });
  await dialog.getByRole('button', { name: 'Render MP4' }).click();
  expect((await download).suggestedFilename()).toMatch(/320x320\.mp4$/);
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
