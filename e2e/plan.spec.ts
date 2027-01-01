import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

import { Feature } from '../src/lib/sync/gen/updraft/v1alpha1/meta_pb';
import { PathPlace_Kind, PlannerDataService } from '../src/lib/sync/gen/updraft/v1alpha1/planner_pb';
import { expect, test } from './fixtures';
import { EMAIL, mockServer, NAME, PASSWORD, SERVER } from './server';

const column = (page: import('@playwright/test').Page) => page.getByRole('group', { name: 'Panels' });
const titles = (page: import('@playwright/test').Page) =>
  column(page).getByRole('heading', { level: 2 }).allTextContents();

test('planner panels start collapsed, move, persist and reset', async ({ page }) => {
  await page.goto('/plan');
  await expect
    .poll(() => titles(page))
    .toEqual([
      'Saved plans',
      'Thermal overlay',
      'XC score',
      'Task',
      'FAI triangle',
      'Glide',
      'Route profile',
      'Forecast',
      'Airspace',
      'Export'
    ]);

  for (const name of [
    'Thermal overlay',
    'XC score',
    'Task',
    'FAI triangle',
    'Glide',
    'Route profile',
    'Forecast',
    'Airspace'
  ]) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-expanded', 'false');
  }

  await page.getByRole('button', { name: 'Thermal overlay panel actions' }).click();
  await expect(page.getByRole('menuitem', { name: /^Move to/ })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Remove' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect
    .poll(() => titles(page))
    .toEqual([
      'Saved plans',
      'XC score',
      'Thermal overlay',
      'Task',
      'FAI triangle',
      'Glide',
      'Route profile',
      'Forecast',
      'Airspace',
      'Export'
    ]);

  await page.reload();
  await expect
    .poll(() => titles(page))
    .toEqual([
      'Saved plans',
      'XC score',
      'Thermal overlay',
      'Task',
      'FAI triangle',
      'Glide',
      'Route profile',
      'Forecast',
      'Airspace',
      'Export'
    ]);

  await page.getByRole('button', { name: 'Airspace', exact: true }).click();
  await page.getByRole('button', { name: 'XC score panel actions' }).click();
  await page.getByRole('menuitem', { name: 'Reset layout' }).click();
  await expect
    .poll(() => titles(page))
    .toEqual([
      'Saved plans',
      'Thermal overlay',
      'XC score',
      'Task',
      'FAI triangle',
      'Glide',
      'Route profile',
      'Forecast',
      'Airspace',
      'Export'
    ]);
  await expect(page.getByRole('button', { name: 'Airspace', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

test('the XC switch turns scoring on and off, legs show with a route', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.2'));
  await expect(page.getByRole('region', { name: 'Legs' })).toBeVisible();

  await page.getByRole('button', { name: 'XC score', exact: true }).click();
  const xc = page.getByRole('region', { name: 'XC score' });
  await expect(xc.getByRole('combobox')).toBeDisabled();
  await expect(xc).not.toContainText(/\d+ points/);

  await xc.getByRole('checkbox', { name: 'Score flights' }).check();
  await expect(xc.getByRole('combobox')).toBeEnabled();
  await expect(xc).toContainText(/\d+ points/, { timeout: 15_000 });

  await xc.getByRole('checkbox', { name: 'Score flights' }).uncheck();
  await expect(xc).not.toContainText(/\d+ points/);
});

test('the FAI triangle panel closes the route and suggests a valid triangle', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));
  await page.getByRole('button', { name: 'FAI triangle', exact: true }).click();
  const panel = page.getByRole('region', { name: 'FAI triangle' });
  await expect(panel).toContainText('AB');

  await panel.getByRole('checkbox', { name: 'FAI triangle' }).check();
  await expect(page.getByRole('button', { name: /^Point \d+$/ })).toHaveCount(4);

  await panel.getByRole('button', { name: 'Suggest', exact: true }).click();
  await expect(panel).toContainText('Valid FAI triangle');
});

test('a route is saved, reopened from the URL, edited and deleted', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.2'));
  const panel = page.getByRole('region', { name: 'Saved plans' });
  await expect(panel.getByText('No saved plans yet')).toBeVisible();

  await panel.getByLabel('Name').fill('Morning loop');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/plan=/);
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await expect(panel.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();

  // The route is gone from the URL, only the id is left to open it.
  await page.goto(
    page
      .url()
      .replace(/[?&]r=[^&]*/, '')
      .replace('&', '?')
  );
  await expect(panel.getByLabel('Name')).toHaveValue('Morning loop');
  await expect(panel.getByRole('listitem')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('region', { name: 'Legs' })).toBeVisible();

  await panel.getByLabel('Note').fill('Check the wind');
  await expect(panel.getByText('Unsaved changes')).toBeAttached();
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByText('Unsaved changes')).toHaveCount(0);

  page.once('dialog', (d) => d.accept());
  await panel.getByRole('button', { name: 'Delete Morning loop' }).click();
  await expect(panel.getByText('No saved plans yet')).toBeVisible();
  await expect(page).not.toHaveURL(/plan=/);
});

test('the save form waits for two points', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8'));
  const panel = page.getByRole('region', { name: 'Saved plans' });
  await expect(panel.getByText('Add two points to save a plan.')).toBeVisible();
  await expect(panel.getByLabel('Name')).toHaveCount(0);
  await expect(panel.getByText('No saved plans yet')).toBeVisible();
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
  await expect(panel.getByLabel('Name')).toBeVisible();
});

test('the map shows a loading status until the style is ready', async ({ page }) => {
  await page.route(/tile|\.pbf|\.png|style/, (r) => r.abort());
  await page.goto('/plan');
  await expect(page.getByRole('status').filter({ hasText: 'Loading map' })).toBeVisible();
});

test('the route downloads as an XCTrack task', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click()
  ]);
  expect(file.suggestedFilename()).toMatch(/\.xctsk$/);
  const task = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString())) as {
    turnpoints: unknown[];
  };
  expect(task.turnpoints).toHaveLength(2);
});

test.describe('plugins', () => {
  // The service worker would answer plugin requests itself, bypassing page.route.
  test.use({ serviceWorkers: 'block' });

  const URL = 'https://plugins.example.test/plan-hello.js';
  const plugin = `
    export default {
      id: 'test/plan-hello', name: 'Plan Hello', kind: 'studio', apiVersion: 2, dock: 'right',
      hosts: ['plan'], requires: ['updraft/plan@1'],
      mount(el, ctx) {
        const plan = ctx.use('updraft/plan@1');
        const marker = document.createElement('i');
        marker.dataset.testid = 'plugin-marker';
        ctx.overlay.append(marker);
        const draw = () => { el.textContent = 'points=' + plan.points().length; };
        const stop = plan.on('route', draw);
        draw();
        return () => stop();
      }
    };`;

  test('a plan plugin shows in the planner, can be removed and uninstalled', async ({ page }) => {
    await page.route(URL, (route) =>
      route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: plugin })
    );
    await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add plugin' });
    await dialog.getByLabel(/^Plugin address/).fill(URL);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.getByRole('button', { name: 'Install' }).click();
    await expect(dialog).toBeHidden();

    await expect
      .poll(() => titles(page))
      .toEqual([
        'Saved plans',
        'Thermal overlay',
        'XC score',
        'Task',
        'FAI triangle',
        'Glide',
        'Route profile',
        'Forecast',
        'Airspace',
        'Export',
        'Legs',
        'Plan Hello'
      ]);
    const panel = page.getByRole('region', { name: 'Plan Hello' });
    // Not collapsed, so it is mounted.
    await expect(panel).toContainText('points=2');
    await expect(page.getByTestId('plugin-marker')).toHaveCount(1);

    await page.getByRole('button', { name: 'Plan Hello panel actions' }).click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('plugin-marker')).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('button', { name: 'Airspace', exact: true })).toBeVisible();
    await expect(panel).toHaveCount(0);

    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Plan Hello' }).check();
    await expect(panel).toContainText('points=2');

    // The menu stays open.
    await page.getByRole('button', { name: 'Uninstall plugin Plan Hello' }).click();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Plan Hello' })).toHaveCount(0);
  });

  test('an xc-planner plugin adds an export and a league and can be uninstalled', async ({ page }) => {
    const planUrl = 'https://plugins.example.test/csv-club.js';
    const body = `export default {
      id: 'test/csv-club', name: 'CSV Club', kind: 'xc-planner', apiVersion: 1,
      exports: [{ label: 'CSV test', extension: 'csv', write: (r) => r.points.length + '' }],
      leagues: [{ id: 'club', label: 'Club test league', rules: [{ name: 'Free', type: 'free', multiplier: 1 }] }]
    };`;
    await page.route(planUrl, (route) =>
      route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body })
    );
    await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add plugin' });
    await dialog.getByLabel(/^Plugin address/).fill(planUrl);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByLabel('Export format').getByRole('option', { name: 'CSV test (.csv)' })).toBeAttached();
    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await expect(page.getByRole('list', { name: 'Tasks and leagues' })).toContainText('Exports: 1, Leagues: 1');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'XC score', exact: true }).click();
    await expect(page.getByRole('region', { name: 'XC score' }).getByRole('combobox')).toContainText(
      'Club test league'
    );

    await page.getByRole('button', { name: 'Panels', exact: true }).click();
    await page.getByRole('button', { name: 'Uninstall plugin CSV Club' }).click();
    await expect(page.getByLabel('Export format').getByRole('option', { name: 'CSV test (.csv)' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Tasks and leagues' })).toHaveCount(0);
  });
});

test('Ctrl+Z undoes a route point and Ctrl+Shift+Z redoes it', async ({ page }) => {
  await page.goto('/plan');
  const map = page.locator('.map');
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  const points = () => new URL(page.url()).searchParams.get('r')?.split('~').length ?? 0;

  await page.mouse.click(box.x + box.width / 3, box.y + box.height / 2);
  await expect.poll(points).toBe(1);
  // Clicks within the settle window of the history count as one step.
  await new Promise((r) => setTimeout(r, 500));
  await page.mouse.click(box.x + (box.width * 2) / 3, box.y + box.height / 2);
  await expect.poll(points).toBe(2);

  await page.keyboard.press('Control+z');
  await expect.poll(points).toBe(1);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(points).toBe(2);
});

test('the planner top bar shows the title, undo, the route actions and a language menu', async ({ page }) => {
  await page.goto('/plan');
  const bar = page.locator('header.top');
  await expect(bar.getByText('XC planner')).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Undo/ })).toBeVisible();
  for (const name of ['Remove selected point', 'Clear', 'Copy link']) {
    await expect(bar.getByRole('button', { name })).toBeVisible();
  }

  await expect(bar.getByRole('button', { name: 'Help' })).toBeVisible();
  await bar.getByRole('button', { name: 'Language' }).click();
  await expect(page.getByRole('button', { name: 'Deutsch' })).toBeVisible();
});

test('the new task formats download with their header', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
  const heads: [string, string, string][] = [
    ['SeeYou task (.cup)', '.cup', 'name,code,country'],
    ['XCSoar task (.tsk)', '.tsk', '<?xml'],
    ['Google Earth KML (.kml)', '.kml', '<?xml'],
    ['FormatGEO waypoints (.wpt)', '.wpt', '$FormatGEO']
  ];

  for (const [label, ext, head] of heads) {
    await page.getByLabel('Export format').selectOption({ label });
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download', exact: true }).click()
    ]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\${ext}$`));
    const text = Buffer.concat(await (await file.createReadStream()).toArray()).toString();
    expect(text.startsWith(head)).toBe(true);
  }
});

test('own OpenAir files are listed, can be hidden and deleted, and stay after reload', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Airspace', exact: true }).click();
  const text = [
    'AC D',
    'AN Test Zone',
    'AL GND',
    'AH FL65',
    'DP 47:00:00 N 008:00:00 E',
    'DP 47:00:00 N 008:30:00 E',
    'DP 47:30:00 N 008:30:00 E',
    'AC D',
    'AN Broken',
    'AL GND',
    'AH FL65',
    'DP nope'
  ].join('\n');
  await page
    .getByLabel('Add OpenAir file')
    .setInputFiles({ name: 'zones.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });

  await expect(page.getByText('zones.txt', { exact: true })).toBeVisible();
  await expect(page.getByText('Airspaces: 1')).toBeVisible();
  await expect(page.getByText(/1 lines skipped: line 12/)).toBeVisible();

  const show = page.getByRole('checkbox', { name: 'Show zones.txt' });
  await show.uncheck();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Show zones.txt' })).not.toBeChecked();

  await page.getByRole('button', { name: 'Delete zones.txt' }).click();
  await expect(page.getByText('zones.txt', { exact: true })).toHaveCount(0);
});

test('place search picks a result with the keyboard and adds no route point', async ({ page }) => {
  await page.route('https://photon.komoot.io/**', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [11.57, 48.14] },
            properties: { name: 'Munich', state: 'Bavaria', country: 'Germany' }
          }
        ]
      }
    })
  );
  await page.goto('/plan');
  const box = page.getByRole('combobox', { name: 'Search places' });
  await box.fill('Munich');
  const option = page.getByRole('option', { name: /Munich/ });
  await expect(option).toBeVisible();
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(option).toBeHidden();
  expect(new URL(page.url()).searchParams.get('r')).toBeNull();
});

test('the measure tool adds points on the map without touching the route', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));
  const canvas = page.locator('.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  await page.keyboard.press('m');
  const card = page.getByRole('region', { name: 'Measure' });
  await expect(card).toContainText('Click the map');

  await canvas.click({ position: { x: 100, y: 100 } });
  await canvas.click({ position: { x: 300, y: 200 } });
  await expect(page.getByRole('button', { name: /^Measure point \d+$/ })).toHaveCount(2);
  await expect(card.getByRole('row', { name: /^1-2/ })).toContainText('km');
  await expect(page.locator('.measure-leg')).toHaveText(/^[\d.,]+ (km|m)$/);
  await expect(page.getByRole('button', { name: /^Point \d+$/ })).toHaveCount(3);

  await page.keyboard.press('Delete');
  await expect(page.getByRole('button', { name: /^Measure point \d+$/ })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(page.getByRole('button', { name: /^Point \d+$/ })).toHaveCount(3);
});

test('route points stay locked while the measure tool is on', async ({ page }) => {
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  // Point 1 sits under the sidebar panels at this window size.
  const point = page.getByRole('button', { name: 'Point 3' });
  await expect(point).toBeVisible();
  const url = page.url();
  await page.keyboard.press('m');

  const box = (await point.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // A click on the point adds a measure point, a drag moves the map, not the point.
  await page.mouse.click(x, y);
  await expect(page.getByRole('button', { name: /^Measure point \d+$/ })).toHaveCount(1);
  await page.mouse.move(x + 5, y + 5);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 60, { steps: 5 });
  await page.mouse.up();
  expect(page.url()).toBe(url);

  await page.keyboard.press('Escape');
  await expect(point).toHaveCSS('pointer-events', 'auto');
});

test('the route profile lists each leg and asks for a route without one', async ({ page }) => {
  await page.goto('/plan');
  await page.getByRole('button', { name: 'Route profile', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Route profile' });
  await expect(panel).toContainText('Add two or more route points');

  // Terrain tiles are blocked offline, so the panel says so instead of drawing.
  // The panel stays open after the reload.
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));
  await expect(panel.getByRole('alert')).toContainText('terrain could not load');
});

/** A 256 px Terrarium tile of flat ground at 512 m: red 130, green 0, blue 0. */
function flatTile(): Buffer {
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }

    return (c ^ -1) >>> 0;
  };

  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };

  const header = Buffer.alloc(13);
  header.writeUInt32BE(256, 0);
  header.writeUInt32BE(256, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 256 }, () => [130, 0, 0]).flat())]);
  const raw = Buffer.concat(Array.from({ length: 256 }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

test('the route profile draws the terrain and checks each leg against the glide', async ({ page }) => {
  const tile = flatTile();
  await page.route(/elevation-tiles-prod/, (route) => route.fulfill({ contentType: 'image/png', body: tile }));
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));
  await page.getByRole('button', { name: 'Route profile', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Route profile' });
  await expect(panel.getByRole('img', { name: /Side view of the route/ })).toBeVisible();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Leg 1' })).toContainText('above ground');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Leg 2' })).toBeVisible();

  await panel.getByRole('img', { name: /Side view of the route/ }).click();
  await expect(panel).toContainText('No airspace over this point.');

  // Pick mode: a click on a leg of the map picks the slice there and adds no point.
  await page.reload();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Leg 2' })).toBeVisible();
  await expect(panel).not.toContainText('No airspace over this point.');
  const pick = panel.getByRole('button', { name: 'Pick on map' });
  await pick.click();
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
  const middle = (await page.getByRole('button', { name: 'Insert point before 2' }).boundingBox())!;
  await page.mouse.click(middle.x + middle.width / 2, middle.y + middle.height / 2);
  await expect(panel).toContainText('No airspace over this point.');
  await expect(page.locator('button.pt')).toHaveCount(3);
});

/** An Open-Meteo answer of 7 calm days with a windy third day. */
function fakeForecast() {
  const time: string[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 24; h++) {
      time.push(`2026-07-${String(d + 1).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`);
    }
  }

  const fill = (v: number | ((i: number) => number)) => time.map((_, i) => (typeof v === 'number' ? v : v(i)));
  const levels = Object.fromEntries(
    [1000, 925, 850, 800, 700, 600, 500].flatMap((l, k) => [
      [`temperature_${l}hPa`, fill(20 - k * 6)],
      [`dew_point_${l}hPa`, fill(10 - k * 8)],
      [`geopotential_height_${l}hPa`, fill(100 + k * 900)]
    ])
  );
  return {
    elevation: 500,
    hourly: {
      time,
      wind_speed_10m: fill((i) => (Math.floor(i / 24) === 2 ? 12 : 2)),
      wind_direction_10m: fill(270),
      wind_gusts_10m: fill(4),
      temperature_2m: fill(22),
      dew_point_2m: fill(12),
      cloud_cover_low: fill(10),
      cloud_cover_mid: fill(0),
      cloud_cover_high: fill(0),
      boundary_layer_height: fill(1500),
      cape: fill(100),
      precipitation: fill(0),
      precipitation_probability: fill(5),
      pressure_msl: fill(1015),
      wind_speed_850hPa: fill(4),
      wind_direction_850hPa: fill(260),
      wind_speed_700hPa: fill(7),
      wind_direction_700hPa: fill(250),
      ...levels
    }
  };
}

test('the forecast shows the days, rates them and keeps a saved place', async ({ page }) => {
  const body = JSON.stringify(fakeForecast());
  await page.route(/api\.open-meteo\.com/, (route) => route.fulfill({ contentType: 'application/json', body }));
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
  await page.getByRole('button', { name: 'Forecast', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Forecast', exact: true });

  const days = panel.getByRole('group', { name: 'Days' }).getByRole('button');
  await expect(days).toHaveCount(7);
  await expect(days.first()).toContainText('Looks flyable');
  await expect(days.nth(2)).toContainText('Not flyable');
  await days.nth(2).click();
  await expect(panel).toContainText('Not flyable: surface wind.');
  await expect(panel.getByRole('region', { name: 'Hourly forecast' }).getByRole('row')).toHaveCount(25);
  await expect(panel.getByRole('img', { name: 'Temperature and dew point by height' })).toBeVisible();

  await panel.getByLabel('Name of this place').fill('Home hill');
  await panel.getByRole('button', { name: 'Save place' }).click();
  await expect(panel.getByRole('combobox', { name: 'Place', exact: true })).toContainText('Home hill');
});

test('the forecast warns of a south foehn when the route is in the lee', async ({ page }) => {
  const forecast = JSON.stringify(fakeForecast());
  const time = fakeForecast().hourly.time;
  const point = (pressure: number, speed = 0, dir = 0) => ({
    hourly: {
      time,
      pressure_msl: time.map(() => pressure),
      wind_speed_700hPa: time.map(() => speed),
      wind_direction_700hPa: time.map(() => dir)
    }
  });
  const foehn = JSON.stringify([point(1021), point(1014), point(1000, 15, 185)]);
  await page.route(/api\.open-meteo\.com/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: route.request().url().includes('pressure_msl,wind_speed_700hPa') ? foehn : forecast
    })
  );
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2'));
  await page.getByRole('button', { name: 'Forecast', exact: true }).click();
  const section = page.getByRole('region', { name: 'Foehn', exact: true });

  await expect(section).toContainText('South foehn');
  await expect(section).toContainText('the route is on the lee side');
  await expect(section).toContainText('+7.0 hPa');
  await expect(section).toContainText('No warning does not mean the day is safe.');
  await expect(page.locator('.foehn-banner')).toContainText('South foehn');
});

test('a walk leg shows its walking time, is no glide and stays with the saved plan', async ({ page }) => {
  const tile = flatTile();
  await page.route(/elevation-tiles-prod/, (route) => route.fulfill({ contentType: 'image/png', body: tile }));
  await page.goto('/plan?r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1'));

  const walk = page.getByRole('button', { name: 'Walk to here' });
  await expect(walk).toBeDisabled();
  await page.getByRole('button', { name: 'Point 1', exact: true }).click();
  await expect(walk).toBeDisabled();
  await page.getByRole('button', { name: 'Point 2', exact: true }).click();
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');

  // 15.2 km on flat ground at 4.5 km/h.
  const leg = page.getByRole('listitem').filter({ hasText: '1 to 2 on foot' });
  await expect(leg).toContainText('3 h 22 min');
  await expect(leg).toContainText('Ascent 0 m, descent 0 m');
  await page.keyboard.press('Control+z');
  await expect(leg).toBeHidden();
  await page.keyboard.press('Control+Shift+z');
  await expect(leg).toBeVisible();
  await page.getByLabel('Flat (km/h)').fill('3');
  await page.getByLabel('Flat (km/h)').blur();
  await expect(leg).toContainText('5 h 03 min');

  await page.getByRole('button', { name: 'Route profile', exact: true }).click();
  const profile = page.getByRole('region', { name: 'Route profile' });
  await expect(profile.getByRole('listitem').filter({ hasText: 'Leg 1' })).toContainText('On foot, no glide');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/plan=/);
  await page.reload();
  await expect(leg).toContainText('5 h 03 min');

  // An unsaved change elsewhere keeps the walk leg over a reload.
  await page.getByRole('button', { name: 'Point 3', exact: true }).click();
  await page.getByRole('button', { name: 'Remove selected point' }).click();
  await page.reload();
  await expect(leg).toContainText('5 h 03 min');
  await page.goto(page.url().replace(/r=[^&]*/, 'r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1')));

  // Without terrain there is a message and no time.
  await page.unroute(/elevation-tiles-prod/);
  await page.route(/elevation-tiles-prod/, (route) => route.abort());
  await page.getByRole('button', { name: 'Point 3', exact: true }).click();
  await walk.click();
  await expect(page.getByRole('alert').filter({ hasText: 'no walking time' })).toBeVisible();
  await expect(leg).not.toContainText('h 03 min');
});

test('the link keeps walk legs and a task file holds one flight', async ({ page }) => {
  const route = 'r=' + encodeURIComponent('47,8~47,8.2~47.2,8.1~47.3,8.2');
  await page.goto('/plan?' + route);
  await page.getByRole('button', { name: 'Point 3', exact: true }).click();
  await page.getByRole('button', { name: 'Walk to here' }).click();
  await expect(page).toHaveURL(/[?&]w=2(&|$)/);
  await page.reload();
  const leg = page.getByRole('listitem').filter({ hasText: '2 to 3 on foot' });
  await expect(leg).toBeVisible();

  await page.getByLabel('Flight', { exact: true }).selectOption('Flight 2: TP03 to TP04');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click()
  ]);
  const task = JSON.parse(await readFile(await file.path(), 'utf8')) as { turnpoints: unknown[] };
  expect(task.turnpoints).toHaveLength(2);

  // Walk legs taken out of a saved plan stay out over a reload.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/plan=/);
  await page.getByRole('button', { name: 'Point 3', exact: true }).click();
  await page.getByRole('button', { name: 'Walk to here' }).click();
  await expect(leg).toBeHidden();
  await expect(page).toHaveURL(/[?&]w=(&|$)/);
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: '2 to 3' })).toBeVisible();
  await expect(leg).toBeHidden();
});

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sync', exact: true }).click();
  const sync = page.getByRole('region', { name: 'Sync' });
  await sync.getByLabel('Server address').fill(SERVER);
  await sync.getByRole('button', { name: 'Connect' }).click();
  await sync.getByLabel('Email or username').fill(EMAIL);
  await sync.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await sync.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sync.getByText(`Signed in as ${NAME}`)).toBeVisible();
}

test('a walk leg follows a path of the server', async ({ page }) => {
  const tile = flatTile();
  await page.route(/elevation-tiles-prod/, (route) => route.fulfill({ contentType: 'image/png', body: tile }));
  await mockServer(page, {
    fake: {
      features: [Feature.PATH_NETWORK],
      routes: (router) =>
        router.rpc(PlannerDataService.method.getPathNetwork, () => ({
          tiles: [
            {
              row: 1370,
              column: 1880,
              nodeId: [1n, 1n],
              nodeLat: [4701000, 0],
              nodeLon: [801000, 4000],
              nodeHeight: [500, 700],
              edgeFrom: [0],
              edgeTo: [1],
              edgeLengthM: [4500],
              edgeAscentM: [300],
              edgeDescentM: [100],
              edgeDifficulty: [2],
              edgePoints: [1],
              pointLat: [1000],
              pointLon: [2000]
            }
          ]
        }))
    }
  });
  await signIn(page);
  await page.goto('/plan?w=1&r=' + encodeURIComponent('47.01,8.01~47.01,8.05~47.3,8.2'));

  // 1 h on the flat plus half of 55 min up and down, on 4.5 km instead of the 3 km of the straight line.
  const leg = page.getByRole('listitem').filter({ hasText: '1 to 2 on foot' });
  await expect(leg).toContainText('4.5 km');
  await expect(leg).toContainText('Ascent 300 m, descent 100 m');
  await expect(leg).toContainText('1 h 28 min');
  await expect(leg).not.toContainText('no path data');

  const download = page.waitForEvent('download');
  const formats = page.getByLabel('Export format');
  await formats.selectOption(await formats.locator('option', { hasText: '(.gpx)' }).getAttribute('value'));
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  expect(await readFile(await (await download).path(), 'utf8')).toContain('<trkpt lat="47.02" lon="8.03"/>');

  // Off the network the leg is a straight line again.
  await page.goto('/plan?w=1&r=' + encodeURIComponent('47.05,8.01~47.05,8.05'));
  await expect(leg).toContainText('Straight line, no path data for this leg.');
});

test('hike and fly finds a trip, makes it the route and passes a dragged point', async ({ page }) => {
  const tile = flatTile();
  await page.route(/elevation-tiles-prod/, (route) => route.fulfill({ contentType: 'image/png', body: tile }));
  await page.route(/open-meteo/, (route) => route.abort());
  const today = new Date().setUTCHours(0, 0, 0, 0);
  const zone = (lon: number) => ({
    id: String(lon),
    lat: 47.125,
    lon,
    elevationM: 1000,
    hours: Array.from({ length: 72 }, (_, i) => ({
      timeMs: BigInt(today + i * 3_600_000),
      thermalMs: 2,
      ceilingAglM: 1800,
      windMs: 1,
      windDir: 270
    }))
  });
  await mockServer(page, {
    fake: {
      features: [Feature.PATH_NETWORK, Feature.PLANNER_DATA],
      routes: (router) =>
        router
          .rpc(PlannerDataService.method.getXcZones, () => ({ zones: [zone(8.125), zone(8.375)] }))
          .rpc(PlannerDataService.method.getPathNetwork, () => ({
            tiles: [
              {
                // A summit 3 km from the start and 1200 m above it, and 25 km of flat path to the goal.
                row: 1371,
                column: 1880,
                nodeId: [1n, 1n, 1n],
                nodeLat: [4710000, 0, 0],
                nodeLon: [801000, 4000, 29000],
                nodeHeight: [512, 1712, 512],
                edgeFrom: [0, 0],
                edgeTo: [1, 2],
                edgeLengthM: [3000, 25000],
                edgeAscentM: [1200, 0],
                edgeDescentM: [0, 0],
                edgeDifficulty: [2, 1],
                edgePoints: [0, 0],
                places: [{ kind: PathPlace_Kind.SUMMIT, name: 'Testhorn', node: 1 }]
              }
            ]
          }))
    }
  });
  await signIn(page);
  await page.goto('/plan?r=' + encodeURIComponent('47.1,8.01~47.1,8.34'));

  await expect(page.getByRole('region', { name: 'Hike and fly' })).toHaveCount(0);
  // The field width of the planner must not stretch or squash them.
  const fly = await page.getByRole('radio', { name: 'Fly', exact: true }).boundingBox();
  expect(fly).toMatchObject({ width: 18, height: 18 });
  await page.getByRole('radio', { name: 'Hike and fly' }).check();
  const panel = page.getByRole('region', { name: 'Hike and fly' });
  const tomorrow = await page.evaluate(() => {
    const d = new Date(Date.now() + 86_400_000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  await panel.getByLabel('First day').fill(tomorrow);
  await panel.getByRole('button', { name: 'Find routes' }).click();

  const fastest = panel.getByRole('button', { name: 'Fastest' });
  await expect(fastest).toContainText('On foot 3.0 km');
  await expect(fastest).toContainText('Ascent 1200 m');
  await expect(fastest).toContainText('Relaunches: 0, nights: 0');
  await expect(panel.getByRole('button', { name: 'Safest' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Climb 1', exact: true })).toBeVisible();

  // The dragged point is a new route point that the next plan passes.
  const map = (await page.locator('.maplibregl-canvas').boundingBox())!;
  const [x, y] = [map.x + map.width / 2 + 40, map.y + map.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 5, y + 20, { steps: 4 });
  await page.mouse.move(x + 5, y + 30);
  await page.mouse.up();
  await expect(page.getByRole('button', { name: 'Point 3', exact: true })).toBeVisible();
  await expect(fastest).toContainText('On foot 3.0 km');

  await panel.getByRole('button', { name: 'Use this route' }).click();
  await expect(page.getByRole('img', { name: 'Climb 1', exact: true })).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: '1 to 2 on foot' })).toContainText('3.0 km');
  await expect(page.getByRole('button', { name: 'Point 4', exact: true })).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('w')).toBe('1');

  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.getByRole('button', { name: 'Point 4', exact: true })).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).searchParams.has('w')).toBe(false);
});
