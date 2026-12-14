import { readFileSync } from 'node:fs';

import { buildIgc } from '@linogics/updraft-analysis/domain/testing/igc-builder';
import type { Page } from '@playwright/test';

import { expect, openDemoStudio, showOnly2D, test } from './fixtures';

test('home page uses the Sora display font', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'updraft, all tools' })).toBeVisible();
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toMatch(/^"?Sora"?,/);
  expect(await page.evaluate(async () => (await document.fonts.ready, document.fonts.check('14px Sora')))).toBe(true);
});

test('demo opens the editor layout: outliner, viewport, inspector and timeline', async ({ page }) => {
  await openDemoStudio(page);
  await expect(page.locator('aside')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Altitude' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('separator', { name: 'Outliner' })).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Side panel' })).toBeVisible();
});

test('studio without flights offers the logbook next to the message', async ({ page }) => {
  await page.goto('/studio');
  await expect(page.getByRole('heading', { name: 'No flight open' })).toBeVisible();
  await expect(page.getByText('Open flights from the logbook to replay them here.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'updraft, all tools' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to logbook' }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('studio with unknown flight ids shows a distinct error', async ({ page }) => {
  await page.goto('/studio?f=missing');
  await expect(page.getByRole('heading', { name: 'Could not open the flights' })).toBeVisible();
  await expect(page.getByText('None of the requested flights were found in this browser.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to logbook' })).toBeVisible();
});

test('smooth lines are on by default and stay out of the URL', async ({ page }) => {
  await openDemoStudio(page);
  expect(new URL(page.url()).searchParams.has('smooth')).toBe(false);
  const smooth = page.getByRole('region', { name: 'Track' }).getByRole('checkbox', { name: 'Smooth' });
  await expect(smooth).toBeChecked();

  await smooth.uncheck();
  await expect(page).toHaveURL(/[?&]smooth=0/);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Track' }).getByRole('checkbox', { name: 'Smooth' })).not.toBeChecked();
});

test('airspaces need a key, are on by default with one and stay on after reload', async ({ page }) => {
  await openDemoStudio(page);
  const region = page.getByRole('region', { name: 'Airspace' });
  await region.getByRole('button', { name: 'Airspace', exact: true }).click();
  await expect(region.getByRole('checkbox', { name: 'Airspaces' })).toBeDisabled();

  await region.getByLabel('openAIP key').fill('test-key');
  await page.keyboard.press('Tab');
  await expect(region.getByRole('checkbox', { name: 'Airspaces' })).toBeEnabled();
  await expect(region.getByRole('checkbox', { name: 'Airspaces' })).toBeChecked();

  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Airspace' }).getByRole('checkbox', { name: 'Airspaces' })
  ).toBeChecked();
});

test('removing the thermal overlay panel turns it off, adding it turns it on', async ({ page }) => {
  await openDemoStudio(page);
  await page.getByRole('button', { name: /^Panels/ }).click();
  const panelSwitch = page.getByRole('checkbox', { name: 'Thermal overlay' });
  await panelSwitch.uncheck();
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('thermalOverlayPrefs') ?? 'null') as { enabled: boolean });
  expect((await stored()).enabled).toBe(false);

  await panelSwitch.check();
  await page.keyboard.press('Escape');
  const region = page.getByRole('region', { name: 'Thermal overlay' });
  await region.getByRole('button', { name: 'Thermal overlay', exact: true }).click();
  await expect(region.getByRole('checkbox', { name: 'Show thermal overlay' })).toBeChecked();
});

test('a collapsed outliner stays collapsed after reload', async ({ page }) => {
  await openDemoStudio(page);
  const outliner = page.getByRole('navigation', { name: 'Outliner' });
  const splitter = page.getByRole('separator', { name: 'Outliner' });
  await splitter.focus();
  await page.keyboard.press('Enter');
  await expect(outliner).toBeHidden();

  await page.reload();
  await expect(splitter).toBeVisible({ timeout: 30_000 });
  await expect(outliner).toBeHidden();
  await splitter.click();
  await expect(outliner).toBeVisible();
});

test('dragging the outliner splitter to the edge collapses it and dragging back reopens it', async ({ page }) => {
  await openDemoStudio(page);
  const outliner = page.getByRole('navigation', { name: 'Outliner' });
  const splitter = page.getByRole('separator', { name: 'Outliner' });
  const box = (await splitter.boundingBox())!;
  const y = box.y + box.height / 2;

  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 100, y, { steps: 5 });
  await page.mouse.move(2, y, { steps: 5 });
  await page.mouse.up();
  await expect(outliner).toBeHidden();

  const strip = (await splitter.boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(400, y, { steps: 10 });
  await page.mouse.up();
  await expect(outliner).toBeVisible();
});

test('arrow keys resize the outliner from its splitter', async ({ page }) => {
  await openDemoStudio(page);
  const outliner = page.getByRole('navigation', { name: 'Outliner' });
  const before = (await outliner.boundingBox())!.width;
  await page.getByRole('separator', { name: 'Outliner' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await outliner.boundingBox())!.width).toBe(before + 32);
});

test('phone layout stacks the panels without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemoStudio(page);
  await expect(page.locator('aside')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBe(0);
});

test('a hidden panel stays hidden after reload and can be shown again', async ({ page }) => {
  await openDemoStudio(page);
  const thermals = page.getByRole('region', { name: 'Climbs & glides' });
  await expect(thermals).toBeVisible();

  await page.getByRole('button', { name: /^Panels/ }).click();
  await page.getByRole('checkbox', { name: 'Climbs & glides' }).uncheck();
  await expect(thermals).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Outliner' })).toBeVisible({ timeout: 30_000 });
  await expect(thermals).toHaveCount(0);

  await page.getByRole('button', { name: /^Panels/ }).click();
  await page.getByRole('checkbox', { name: 'Climbs & glides' }).check();
  await expect(thermals).toBeVisible();
});

test('the actions menu moves Stats to the left dock and keeps focus on it', async ({ page }) => {
  await openDemoStudio(page);
  const stats = page.getByRole('region', { name: 'Stats' });
  await expect(page.locator('aside').getByRole('region', { name: 'Stats' })).toBeVisible();

  await page.getByRole('button', { name: 'Stats panel actions' }).click();
  await page.getByRole('menuitem', { name: 'Move to left dock' }).click();

  await expect(page.getByRole('navigation', { name: 'Outliner' }).getByRole('region', { name: 'Stats' })).toBeVisible();
  await expect(stats).toHaveCount(1);
  await expect(page.locator('aside').getByRole('region', { name: 'Stats' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stats panel actions' })).toBeFocused();
  await expect(page.getByText('Stats moved to left dock, position 3')).toBeAttached();
});

test('the Stats plugin follows the selected pilot', async ({ page }) => {
  await openDemoStudio(page);
  const stats = page.locator('aside').getByRole('region', { name: 'Stats' });
  await expect(stats).toContainText('Duration');
  const before = await stats.innerText();
  await page.locator('button.name').nth(1).click();

  await expect(stats).not.toHaveText(before);
});

/** Hides the XC panel, so scoring neither moves the panels nor competes for the CPU during a drag. */
const withoutXc = (page: Page) =>
  page.addInitScript(() => localStorage.setItem('studioLayout', JSON.stringify({ hidden: ['plugin:updraft/xc'] })));

test('dragging Stats by its handle into the left dock moves it there', async ({ page }) => {
  await withoutXc(page);
  await openDemoStudio(page);
  const grip = (await page.getByRole('button', { name: 'Drag Stats' }).boundingBox())!;
  const left = (await page.getByRole('navigation', { name: 'Outliner' }).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 40, grip.y + 40, { steps: 5 });
  await page.mouse.move(left.x + left.width / 2, left.y + left.height - 20, { steps: 10 });
  await page.mouse.up();

  await expect(page.getByRole('navigation', { name: 'Outliner' }).getByRole('region', { name: 'Stats' })).toBeVisible();
  await expect(page.locator('aside').getByRole('region', { name: 'Stats' })).toHaveCount(0);
  await expect(page.getByText('Stats moved to left dock, position 3')).toBeAttached();
});

test('dragging the Altitude tab after the Timeline tab reorders the tabs', async ({ page }) => {
  await withoutXc(page);
  await openDemoStudio(page);
  const tabs = page.getByRole('tablist', { name: 'Bottom panel' }).getByRole('tab');
  await expect(tabs).toHaveText(['Altitude', 'Timeline']);
  const alt = (await tabs.first().boundingBox())!;
  const timeline = (await tabs.nth(1).boundingBox())!;
  await page.mouse.move(alt.x + alt.width / 2, alt.y + alt.height / 2);
  await page.mouse.down();
  await page.mouse.move(alt.x + alt.width / 2 + 10, alt.y + alt.height / 2, { steps: 3 });
  // A placeholder keeps the lifted tab's place, so the Timeline tab stays where it was.
  await expect(page.locator('.slot')).toHaveCount(1);
  expect((await tabs.nth(1).boundingBox())!.x).toBe(timeline.x);
  await page.mouse.move(timeline.x + timeline.width - 4, timeline.y + timeline.height / 2, { steps: 10 });
  await page.mouse.up();

  await expect(tabs).toHaveText(['Timeline', 'Altitude']);
});

test('hidden XC and Pilots panels cost nothing, showing XC starts scoring', async ({ page }) => {
  // Scoring runs in one worker per flight.
  const workers: string[] = [];
  page.on('worker', (w) => {
    if (/score\.worker/.test(w.url())) workers.push(w.url());
  });
  await page.addInitScript(() => {
    if (!localStorage.getItem('studioLayout')) {
      localStorage.setItem('studioLayout', JSON.stringify({ hidden: ['plugin:updraft/xc', 'plugin:updraft/pilots'] }));
    }
  });
  await openDemoStudio(page);
  await expect(page.getByRole('region', { name: 'Stats' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'XC' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'XC league' })).toHaveCount(0);
  // eslint-disable-next-line playwright/no-wait-for-timeout -- must wait to prove no worker ever spawns
  await page.waitForTimeout(3000);
  expect(workers).toEqual([]);

  await page.getByRole('button', { name: /^Panels/ }).click();
  await page.getByRole('checkbox', { name: 'XC' }).check();
  // The panel starts collapsed. Close the menu so it does not cover the panel.
  await page.keyboard.press('Escape');
  await page.getByRole('region', { name: 'XC' }).getByRole('button', { name: 'XC', exact: true }).click();
  const league = page.getByRole('combobox', { name: 'XC league' });
  await expect(league).toBeVisible();
  // Showing the panel starts scoring.
  await expect.poll(() => workers.length, { timeout: 30_000 }).toBeGreaterThan(0);
});

/** A short synthetic flight of a pilot who is not in the demo. */
const newFlight = () => ({
  name: 'added.igc',
  mimeType: 'text/plain',
  buffer: Buffer.from(
    buildIgc(
      Array.from({ length: 120 }, (_, i) => ({
        sec: 36_000 + i * 5,
        lat: 46.5 + i * 1e-4,
        lon: 8.1,
        gpsAlt: 1500 + i
      })),
      { pilot: 'Added Pilot', date: '010826' }
    )
  )
});

const pilotRows = (page: Page) => page.getByRole('checkbox', { name: /^Show (?!wing$)/ });
const flightIds = (page: Page) => new URL(page.url()).searchParams.getAll('f');

test('?track=<url> loads a track and the URL then holds the flight', async ({ page }) => {
  await page.route('https://tracks.test/a.igc', (route) =>
    route.fulfill({ body: newFlight().buffer, headers: { 'access-control-allow-origin': '*' } })
  );
  await page.goto('/studio?track=' + encodeURIComponent('https://tracks.test/a.igc'));
  await expect(page.getByRole('navigation', { name: 'Outliner' })).toBeVisible({ timeout: 30_000 });
  await expect(pilotRows(page)).toHaveCount(1);
  await expect.poll(() => new URL(page.url()).search).not.toContain('track=');
  expect(flightIds(page)).toHaveLength(1);
});

test('the picker imports a flight and adds it to the studio', async ({ page }) => {
  await openDemoStudio(page);
  const ids = flightIds(page).length;
  const before = ids;
  // The outliner shows before its rows, so wait for one row per demo flight.
  await expect(pilotRows(page)).toHaveCount(before);

  await page.getByRole('button', { name: 'Add pilot' }).click();
  const picker = page.getByRole('dialog', { name: 'Add pilots' });
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('searchbox', { name: /Filter/ })).toBeFocused();
  // Demo flights are already in the studio, so they are locked.
  await expect(picker.getByRole('checkbox', { checked: true, disabled: true }).first()).toBeVisible();

  await picker.locator('input[type=file]').setInputFiles(newFlight());
  const added = picker.getByRole('checkbox', { name: /Added Pilot/ });
  await expect(added).toBeChecked();

  await picker.getByRole('searchbox').fill('nobody');
  await expect(picker.getByText('No stored flights match.')).toBeVisible();
  await picker.getByRole('searchbox').fill('added');
  await picker.getByRole('button', { name: 'Add (1)' }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add pilot' })).toBeFocused();

  await expect(pilotRows(page)).toHaveCount(before + 1);
  await expect(page.getByRole('checkbox', { name: 'Show Added Pilot' })).toBeVisible();
  await expect.poll(() => flightIds(page).length).toBe(ids + 1);
});

test('dropping a track file on the studio adds the pilot', async ({ page }) => {
  await openDemoStudio(page);
  const before = flightIds(page).length;
  await expect(pilotRows(page)).toHaveCount(before);
  const file = newFlight();
  const data = await page.evaluateHandle(
    ({ name, text }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], name, { type: 'text/plain' }));
      return dt;
    },
    { name: file.name, text: file.buffer.toString() }
  );

  const body = page.locator('body');
  await body.dispatchEvent('dragenter', { dataTransfer: data });
  await body.dispatchEvent('dragover', { dataTransfer: data });
  await expect(page.getByText('Drop to add pilots')).toBeVisible();

  await body.dispatchEvent('drop', { dataTransfer: data });
  await expect(page.getByText('Drop to add pilots')).toBeHidden();
  await expect(page.getByRole('checkbox', { name: 'Show Added Pilot' })).toBeVisible();
  await expect(pilotRows(page)).toHaveCount(before + 1);
});

test('a drag without files does not show the drop overlay', async ({ page }) => {
  await openDemoStudio(page);
  const data = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'hello');
    return dt;
  });
  await page.locator('body').dispatchEvent('dragenter', { dataTransfer: data });
  await expect(page.getByText('Drop to add pilots')).toBeHidden();
});

test.describe('plugins', () => {
  // The service worker would answer plugin requests itself, bypassing page.route.
  test.use({ serviceWorkers: 'block' });

  const URL = 'https://plugins.example.test/hello.js';
  const plugin = (over = '') => `
    export default {
      id: 'test/hello', name: 'Hello', kind: 'studio', apiVersion: 2, dock: 'right',
      requires: ['updraft/studio@1'],
      mount(el, ctx) {
        const studio = ctx.use('updraft/studio@1');
        const marker = document.createElement('i');
        marker.dataset.testid = 'plugin-marker';
        ctx.overlay.append(marker);
        const draw = () => {
          const f = studio.flights().find((x) => x.id === studio.selectedId());
          el.textContent = 'pilot=' + f.pilot + ' time=' + studio.time();
        };
        const stops = [studio.on('time', draw), studio.on('selection', draw)];
        draw();
        return () => stops.forEach((s) => s());
      },
      ${over}
    };`;

  async function serve(page: Page, body: string) {
    await page.route(URL, (route) =>
      route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body })
    );
  }

  async function add(page: Page, consent = true) {
    await page.getByRole('button', { name: /^Panels/ }).click();
    await page.getByRole('button', { name: 'Add plugin…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add plugin' });
    await expect(dialog.getByText('A plugin runs with full access to this page and your flights.')).toBeVisible();
    await dialog.getByLabel(/^Plugin address/).fill(URL);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    if (consent) await dialog.getByRole('button', { name: 'Install' }).click();
    return dialog;
  }

  test('a plugin added by URL shows its panel, follows playback, unmounts when hidden and can be uninstalled', async ({
    page
  }) => {
    // Two studio loads and a reload.
    test.slow();
    await openDemoStudio(page);
    await serve(page, plugin());
    const dialog = await add(page);
    await expect(dialog).toBeHidden();

    const panel = page.getByRole('region', { name: 'Hello' });
    await expect(panel).toContainText(/pilot=.+ time=\d+/);
    await expect(page.getByTestId('plugin-marker')).toHaveCount(1);

    const before = await panel.textContent();
    await page.keyboard.press('ArrowRight');
    await expect(panel).not.toHaveText(before!);

    await page.getByRole('button', { name: /^Panels/ }).click();
    await page.getByRole('checkbox', { name: 'Hello' }).uncheck();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('plugin-marker')).toHaveCount(0);

    await page.getByRole('checkbox', { name: 'Hello' }).check();
    await expect(page.getByTestId('plugin-marker')).toHaveCount(1);

    await page.reload();
    await expect(panel).toContainText('pilot=', { timeout: 30_000 });

    await page.getByRole('button', { name: /^Panels/ }).click();
    await page.getByRole('button', { name: 'Uninstall plugin Hello' }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('plugin-marker')).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Outliner' })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /^Panels/ }).click();
    await expect(page.getByRole('checkbox', { name: 'Hello' })).toHaveCount(0);
  });

  test('the bundled example plugin shows the selected pilot', async ({ page }) => {
    await openDemoStudio(page);
    await page.getByRole('button', { name: /^Panels/ }).click();
    await page.getByRole('button', { name: 'Add plugin…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add plugin' });
    await dialog.getByLabel(/^Plugin address/).fill(new globalThis.URL('/plugins/studio/example.js', page.url()).href);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByRole('button', { name: 'Install' }).click();
    await expect(dialog).toBeHidden();

    const pilot = await pilotRows(page).first().getAttribute('aria-label');
    await expect(page.getByRole('region', { name: 'Example' })).toContainText(pilot!.replace(/^Show /, ''));
  });

  test('a plugin with an unsupported apiVersion is rejected inline', async ({ page }) => {
    await openDemoStudio(page);
    await serve(page, plugin().replace('apiVersion: 2', 'apiVersion: 3'));
    const dialog = await add(page, false);
    await expect(dialog.getByRole('alert')).toContainText('Unsupported apiVersion 3');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('region', { name: 'Hello' })).toHaveCount(0);
  });

  test('a plugin that changes data asks for consent and can be revoked in the menu', async ({ page }) => {
    await openDemoStudio(page);
    await serve(page, plugin());
    const dialog = await add(page, false);
    await expect(dialog.getByRole('checkbox', { name: /^Change updraft\/studio@1/ })).toBeChecked();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: /^Panels/ }).click();
    await expect(page.getByRole('checkbox', { name: 'Hello' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Add plugin…' }).click();
    await dialog.getByLabel(/^Plugin address/).fill(URL);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByRole('button', { name: 'Install' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: /^Panels/ }).click();
    const grant = page.getByRole('checkbox', { name: /^Change updraft\/studio@1/ });
    await expect(grant).toBeChecked();
    await grant.uncheck();
    await expect(grant).not.toBeChecked();
  });

  test('a plugin whose mount throws shows an error in its panel only', async ({ page }) => {
    await openDemoStudio(page);
    await serve(page, plugin().replace('mount(el, ctx) {', "mount(el, ctx) { throw new Error('boom');"));
    await add(page);

    await expect(page.getByRole('region', { name: 'Hello' }).getByRole('alert')).toContainText('boom');
    await expect(page.getByRole('region', { name: 'Stats' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Hello' }).getByRole('alert')).toBeVisible();
  });

  test('a plugin draws into the image export and can be switched off', async ({ page }) => {
    test.slow();
    await openDemoStudio(page);
    // Software GL keeps the main thread busy while the 3D view renders, so every click takes seconds.
    // Only the export needs the viewer, so the plugin is installed in the 2D layout.
    await showOnly2D(page);
    await serve(page, plugin(`drawExport(c) { c.fillStyle = '#ff00ff'; c.fillRect(0, 0, 20, 20); }`));
    await expect(await add(page)).toBeHidden();
    await expect(page.getByRole('region', { name: 'Hello' })).toContainText('pilot=');

    await page.getByRole('region', { name: 'Export' }).getByRole('button', { name: 'Export', exact: true }).click();
    const box = page.getByRole('region', { name: 'Export' }).getByRole('checkbox', { name: 'Hello' });
    await expect(box).toBeChecked();
    // The test only reads the top left corner, and software GL renders each frame slowly at full size.
    await page.locator('#export-width').fill('320');
    await page.locator('#export-height').fill('320');

    const corner = async () => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download PNG' }).click();
      const bytes = [...readFileSync(await (await download).path())];
      return page.evaluate(async (b) => {
        const bmp = await createImageBitmap(new Blob([new Uint8Array(b)]));
        const c = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
        c.drawImage(bmp, 0, 0);
        return [...c.getImageData(5, 5, 1, 1).data.slice(0, 3)];
      }, bytes);
    };

    // The export needs the viewer, which is only mounted in the 3D layout.
    await page.getByRole('group', { name: 'Layout' }).getByRole('button', { name: '3D', exact: true }).click();
    expect(await corner()).toEqual([255, 0, 255]);
    await box.uncheck();
    expect(await corner()).not.toEqual([255, 0, 255]);
  });
});

test('Ctrl+Z undoes a layout change and the toolbar button follows', async ({ page }) => {
  await openDemoStudio(page);
  const undo = page.getByRole('button', { name: /^Undo/ });
  const redo = page.getByRole('button', { name: /^Redo/ });
  const layout = (name: string) =>
    page.getByRole('group', { name: 'Layout' }).getByRole('button', { name, exact: true });
  await expect(undo).toBeDisabled();

  await layout('2D').click();
  await expect(layout('2D')).toHaveAttribute('aria-pressed', 'true');
  await expect(undo).toBeEnabled();

  await page.keyboard.press('Control+z');
  await expect(layout('3D')).toHaveAttribute('aria-pressed', 'true');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();

  await page.keyboard.press('Control+Shift+z');
  await expect(layout('2D')).toHaveAttribute('aria-pressed', 'true');
});

test('chart mode switch persists and the wheel zooms the time axis', async ({ page }) => {
  await openDemoStudio(page);
  const modes = page.getByRole('group', { name: 'Chart view' });
  await expect(modes.getByRole('button', { name: 'Altitude' })).toHaveAttribute('aria-pressed', 'true');
  await modes.getByRole('button', { name: 'Speed' }).click();
  await expect(modes.getByRole('button', { name: 'Speed' })).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.getByRole('group', { name: 'Chart view' }).getByRole('button', { name: 'Speed' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );

  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveCount(0);
  await page.locator('.u-over').hover();
  await page.mouse.wheel(0, -300);
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toBeVisible();
  await page.locator('.u-over').dblclick();
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveCount(0);
});

test('an OpenAir airspace lists a violation that seeks playback', async ({ page }) => {
  const flight = newFlight();
  await page.route('https://tracks.test/a.igc', (route) =>
    route.fulfill({ body: flight.buffer, headers: { 'access-control-allow-origin': '*' } })
  );
  await page.goto('/studio?track=' + encodeURIComponent('https://tracks.test/a.igc'));
  await expect(pilotRows(page)).toHaveCount(1, { timeout: 30_000 });

  const region = page.getByRole('region', { name: 'Airspace' });
  await region.getByRole('button', { name: 'Airspace', exact: true }).click();

  // The flight climbs north along 8.1 E from 46.5 N. The zone holds its later part, so the entry is not the start.
  const text = [
    'AC R',
    'AN Test Zone',
    'AL GND',
    'AH FL999',
    'DP 46:30:18 N 008:00:00 E',
    'DP 46:30:18 N 008:12:00 E',
    'DP 46:45:00 N 008:12:00 E',
    'DP 46:45:00 N 008:00:00 E'
  ].join('\n');
  await region
    .getByLabel('Add OpenAir file')
    .setInputFiles({ name: 'zone.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });

  const clock = page.locator('.clock');
  const before = await clock.textContent();
  const entry = region.getByRole('button', { name: /Test Zone/ });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(clock).not.toHaveText(before!);
});

test('the wing model loads in the 3D scene without a page error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await openDemoStudio(page);
  const wing = page.getByRole('checkbox', { name: 'Show wing' });
  await wing.check();
  await expect(wing).toBeChecked();
  await page.getByRole('slider', { name: 'Wing size' }).fill('10');
  // eslint-disable-next-line playwright/no-wait-for-timeout -- the model loads async, a failure only shows as a late error
  await page.waitForTimeout(1500);
  expect(errors.filter((e) => !/net::|Failed to load resource/.test(e))).toEqual([]);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Show wing' })).toBeChecked({ timeout: 30_000 });
});

test('the measure tool takes the pilot position with its flight height', async ({ page }) => {
  await openDemoStudio(page);
  await showOnly2D(page);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  const card = page.getByRole('region', { name: 'Measure' });
  await card.getByRole('button', { name: 'Add pilot position' }).click();
  await expect(card.getByLabel(/^Height of point 1/)).not.toHaveValue('');

  await page.locator('.maplibregl-canvas').click({ position: { x: 40, y: 40 } });
  await expect(page.getByRole('button', { name: /^Measure point \d+$/ })).toHaveCount(2);
  await expect(card.getByRole('row', { name: /^1-2/ })).toBeVisible();
  await page.keyboard.press('m');
  await expect(card).toBeHidden();
});
