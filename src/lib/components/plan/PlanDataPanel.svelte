<script lang="ts">
  import { distance } from '@linogics/updraft-analysis/domain/geo';
  import { onDestroy, untrack } from 'svelte';

  import type { TaskPoint } from '#lib/domain/task';
  import { siteEntries } from '#lib/map/placeSearch';
  import { m } from '#lib/paraglide/messages';
  import type { MapLayers } from '#lib/plan/mapService.svelte';
  import { covers, loadBox } from '#lib/planner/area';
  import { latest } from '#lib/planner/latest';
  import {
    BREEZE_COLORS,
    BREEZE_STEPS,
    breezeArrow,
    breezeStep,
    solarHour,
    valleyBreeze
  } from '#lib/planner/valleyWind';
  import {
    cellRing,
    clockOf,
    dayOf,
    daysOf,
    DEFAULT_POLAR,
    DISTANCE_COLORS,
    DISTANCE_STEPS,
    distanceStep,
    launchPoint,
    type PilotLevel,
    type RankedZone,
    rankZones,
    type Warning
  } from '#lib/planner/xcZones';
  import type { MapData } from '#lib/plugins/api';
  import { type Hour, loadForecast } from '#lib/plugins/builtin/forecast/forecast';
  import { glide } from '#lib/state/glide.svelte';
  import type { PlanState } from '#lib/state/plan.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { flightRepository } from '#lib/storage';
  import type { BBox, SyncApi, ValleySegment, XcZone } from '#lib/sync/api/http';
  import { formatAlt, formatDistance, formatSpeed } from '#lib/ui/units';

  let {
    plan,
    commit,
    layers,
    api
  }: { plan: PlanState; commit: (next: TaskPoint[]) => void; layers: MapLayers; api: SyncApi } = $props();

  /** Half the side of the loaded box in degrees. Zones are 0.25 degrees, so 2.3 stays under 400 zones. */
  const HALF = { xc: 2.3, valley: 0.8 };
  /** The pointer must be this close to a valley line in meters. */
  const HOVER_M = 2000;
  const LEVELS: PilotLevel[] = ['relaxed', 'skilled', 'expert'];

  let xcOn = $state(false);
  let valleyOn = $state(false);
  let level = $state<PilotLevel>('skilled');
  let day = $state('');
  let hour = $state(14);
  let zones = $state.raw<XcZone[]>([]);
  let modelRun = $state(0);
  let segments = $state.raw<ValleySegment[]>([]);
  /** The map center after the last move, the weather place of the panel. */
  let center = $state.raw<{ lat: number; lon: number } | null>(null);
  /** The forecast of the weather place, with the key of the place it belongs to. */
  let forecast = $state.raw<{ key: string; offset: number | undefined; hours: Hour[] } | null>(null);
  let error = $state('');
  let loading = $state(0);
  let picked = $state<string | null>(null);
  let picking = $state(false);
  let launched = $state(false);
  let xcArea = $state.raw<BBox>();
  let valleyArea = $state.raw<BBox>();
  /** The visible map after the last move. */
  let view = $state.raw<BBox | null>(null);
  let launchTimer: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;
  let armedClick: unknown;

  /** The weather place is the map center rounded to 0.1 degrees, so small moves keep the same forecast. */
  const placeKey = $derived(center && (xcOn || valleyOn) ? `${center.lat.toFixed(1)},${center.lon.toFixed(1)}` : '');
  const current = $derived(forecast?.key === placeKey ? forecast : null);
  /** Seconds the clock of the weather place is ahead of UTC, undefined while unknown. */
  const offset = $derived(current?.offset);
  /** The visible map reaches beyond the loaded box, so part of it shows no data. */
  const partial = $derived.by(() => {
    const out = (a: BBox | undefined) =>
      !!view && !!a && (view.south < a.south || view.north > a.north || view.west < a.west || view.east > a.east);

    return (xcOn && out(xcArea)) || (valleyOn && out(valleyArea));
  });
  const polar = $derived(glide.polar ?? DEFAULT_POLAR);
  const days = $derived(zones.length ? daysOf(zones, offset) : upcoming(offset));
  const month = $derived(Number(day.slice(5, 7)) || 1);
  const ranked = $derived(xcOn && day ? rankZones(zones, day, polar, level, offset) : []);
  const detail = $derived(ranked.find((r) => r.zone.id === picked));
  /** 700 hPa wind of the chosen day and hour. Null when unknown, which is not the same as calm. */
  const ridgeWind = $derived.by(() => {
    const h = current?.hours.find((x) => x.time.startsWith(day) && Number(x.time.slice(11, 13)) === hour);

    return h && Number.isFinite(h.wind700) ? h.wind700 : null;
  });
  const breezes = $derived(
    valleyOn
      ? segments.map((seg) => ({
          seg,
          // The slider is the clock of the weather place, the model needs the solar hour of the segment.
          breeze: valleyBreeze(
            seg,
            month,
            offset === undefined ? hour : solarHour(hour, offset, seg.points[0]?.lon ?? 0),
            ridgeWind ?? 0
          )
        }))
      : []
  );
  const hovered = $derived.by(() => {
    const at = layers.pointer;
    if (!at || !valleyOn) return null;

    let best: { speed: number; regime: string } | null = null;
    let near = HOVER_M;
    for (const { seg, breeze } of breezes) {
      if (breeze.regime === 'calm') continue;

      for (const p of seg.points) {
        const d = distance(at, p);
        if (d < near) {
          near = d;
          best = breeze;
        }
      }
    }

    return best;
  });

  function upcoming(zone?: number): string[] {
    return Array.from({ length: 7 }, (_, i) => dayOf(Date.now() + i * 86_400_000, zone));
  }

  const weekday = (d: string) =>
    new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
  const clock = (t: number) => clockOf(t, offset);
  const km = (v: number) => formatDistance(v * 1000, unitPrefs.units);
  $effect(() => {
    if (!days.includes(day)) day = days[0] ?? '';
  });

  // Loads the zones and the valleys of the map view, again after the view moved out of the loaded box.
  $effect(() => {
    void layers.view;
    const [wantXc, wantValley] = [xcOn, valleyOn];
    if (!wantXc && !wantValley) return;

    const timer = setTimeout(
      () => {
        const c = layers.center();
        if (!c) return;

        center = c;
        view = layers.bounds();
        if (wantXc && !covers(xcArea, c, HALF.xc)) void load('xc', c);
        if (wantValley && !covers(valleyArea, c, HALF.valley)) void load('valley', c);
      },
      xcArea || valleyArea ? 600 : 0
    );

    return () => clearTimeout(timer);
  });

  const gates = { xc: latest(), valley: latest() };

  async function load(what: 'xc' | 'valley', c: { lat: number; lon: number }) {
    const area = loadBox(c, HALF[what]);
    loading++;
    error = '';
    // Set first, so the same box is not asked twice while the answer is on its way.
    if (what === 'xc') xcArea = area;
    else valleyArea = area;

    // Only the newest request of a kind writes, so a slow old answer or error cannot replace a newer one.
    const fail = (e: unknown) => {
      if (what === 'xc') xcArea = undefined;
      else valleyArea = undefined;

      error = m.plandata_failed({ message: e instanceof Error ? e.message : String(e) });
    };

    if (what === 'xc') {
      await gates.xc.run(
        () => api.getXcZones(area),
        (res) => {
          zones = res.zones;
          modelRun = res.modelRun;
        },
        fail
      );
    } else {
      await gates.valley.run(
        () => api.getValleyWinds(area),
        (res) => (segments = res),
        fail
      );
    }

    loading--;
  }

  // One forecast per weather place. It gives the ridge wind and the clock of the place.
  $effect(() => {
    const key = placeKey;
    if (!key) {
      forecast = null;
      return;
    }

    const [lat, lon] = key.split(',').map(Number);
    let alive = true;
    loadForecast(lat, lon)
      .then((f) => alive && (forecast = { key, offset: f.utcOffset, hours: f.hours }))
      .catch(() => alive && (forecast = null));

    return () => (alive = false);
  });

  const fc = (features: unknown[]) => ({ type: 'FeatureCollection', features }) as MapData;
  const poly = (ring: number[][]) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [ring] }
  });
  const line = (pts: { lat: number; lon: number }[]) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) }
  });

  const xcIds = [...DISTANCE_COLORS.map((_, i) => `plandata-xc-${i}`), 'plandata-xc-sel'];
  const valleyIds = BREEZE_COLORS.map((_, i) => `plandata-valley-${i}`);

  $effect(() => {
    if (!xcOn) {
      for (const id of xcIds) layers.removeLayer(id);
      return;
    }

    const steps: unknown[][] = DISTANCE_COLORS.map(() => []);
    for (const r of ranked) steps[distanceStep(r.score.open)].push(poly(cellRing(r.zone)));
    DISTANCE_COLORS.forEach((color, i) =>
      layers.setLayer(`plandata-xc-${i}`, fc(steps[i]), {
        fill: color,
        fillOpacity: 0.45,
        color,
        width: 0.5,
        opacity: 0.6
      })
    );
    layers.setLayer('plandata-xc-sel', fc(detail ? [poly(cellRing(detail.zone))] : []), { color: '#ffffff', width: 3 });
  });

  $effect(() => {
    if (!valleyOn) {
      for (const id of valleyIds) layers.removeLayer(id);
      return;
    }

    const unknown = ridgeWind === null;
    const steps: unknown[][] = BREEZE_COLORS.map(() => []);
    for (const { seg, breeze } of breezes) {
      const arrow = breezeArrow(seg, breeze);
      // Without a ridge wind the speed is a guess, so strong colors stay out.
      if (arrow) for (const part of arrow) steps[Math.min(breezeStep(breeze.speed), unknown ? 2 : 4)].push(line(part));
    }

    BREEZE_COLORS.forEach((color, i) =>
      layers.setLayer(
        `plandata-valley-${i}`,
        fc(steps[i]),
        unknown ? { color, width: 3, opacity: 0.5, dash: [2, 2] } : { color, width: 3 }
      )
    );
  });

  function stopPicking() {
    release?.();
    release = undefined;
    picking = false;
  }

  function togglePick() {
    if (picking) return stopPicking();

    armedClick = layers.click;
    release = layers.claimClicks();
    picking = true;
  }

  $effect(() => {
    const c = layers.click;
    if (!picking || !c || c === armedClick) return;

    const hit = untrack(() =>
      ranked.find((r) => Math.abs(r.zone.lat - c.lat) <= 0.125 && Math.abs(r.zone.lon - c.lon) <= 0.125)
    );

    if (hit) {
      picked = hit.zone.id;
      stopPicking();
    }
  });

  onDestroy(() => {
    stopPicking();
    clearTimeout(launchTimer);
    for (const id of [...xcIds, ...valleyIds]) layers.removeLayer(id);
  });

  /** Takeoffs of the newest logbook flights of each site, the first fix is the takeoff. */
  async function knownSites() {
    try {
      const entries = siteEntries(await flightRepository.list()).slice(0, 40);
      const flights = await Promise.all(entries.map((e) => flightRepository.get(e.id)));

      return flights.flatMap((f) =>
        f?.fixes[0] ? [{ lat: f.fixes[0].lat, lon: f.fixes[0].lon, alt: f.fixes[0].alt }] : []
      );
    } catch {
      return [];
    }
  }

  async function launch(r: RankedZone) {
    const at = launchPoint(r.zone, await knownSites());
    const [first, ...rest] = plan.points;
    commit(first ? [{ ...first, ...at }, ...rest] : [at]);
    launched = true;
    clearTimeout(launchTimer);
    launchTimer = setTimeout(() => (launched = false), 1500);
  }

  const WARN: Record<Warning, () => string> = {
    wind: () => m.plandata_warn_wind(),
    rain: () => m.plandata_warn_rain(),
    storm: () => m.plandata_warn_storm()
  };

  const BAR = 14;
  const bars = $derived.by(() => {
    if (!detail) return null;

    const top = Math.max(...detail.score.hours.map((h) => h.km), 1);
    return detail.score.hours.map((h, i) => {
      const z = detail.zone.hours.find((x) => x.t === h.t);

      return {
        x: i * BAR,
        h: (h.km / top) * 40,
        flyable: h.flyable,
        clouds: [z?.cloudLow ?? 0, z?.cloudMid ?? 0, z?.cloudHigh ?? 0],
        label: `${clock(h.t)} ${km(h.km)}`
      };
    });
  });
</script>

<div class="grid">
  <p class="warn" role="note">{m.plandata_warning()}</p>

  <label class="switch"><input type="checkbox" bind:checked={xcOn} /> {m.plandata_xc()}</label>
  <label class="switch"><input type="checkbox" bind:checked={valleyOn} /> {m.plandata_valley()}</label>

  {#if xcOn || valleyOn}
    <div class="days" role="group" aria-label={m.plandata_days()}>
      {#each days as d (d)}
        <button type="button" aria-pressed={d === day} onclick={() => (day = d)}>{weekday(d)}</button>
      {/each}
    </div>
    {#if error}<p class="muted" role="alert">{error}</p>{:else if loading > 0}<p class="muted" aria-live="polite">
        {m.plandata_loading()}
      </p>{/if}
    {#if partial}<p class="muted">{m.plandata_partial()}</p>{/if}
  {/if}

  {#if xcOn}
    <fieldset>
      <legend>{m.plandata_xc()}</legend>
      <label>
        <span>{m.plandata_level()}</span>
        <select bind:value={level}>
          {#each LEVELS as l (l)}
            <option value={l}>
              {l === 'relaxed'
                ? m.plandata_level_relaxed()
                : l === 'skilled'
                  ? m.plandata_level_skilled()
                  : m.plandata_level_expert()}
            </option>
          {/each}
        </select>
      </label>
      <p class="muted">{m.plandata_wind_note()}</p>
      <ul class="legend" aria-label={m.plandata_legend_xc()}>
        {#each DISTANCE_COLORS as c, i (c)}
          <li>
            <span class="swatch" style:background={c}></span>{DISTANCE_STEPS[i] === 0
              ? '>0'
              : `≥${km(DISTANCE_STEPS[i])}`}
          </li>
        {/each}
      </ul>
      {#if modelRun}<p class="muted">{m.plandata_model_run({ time: new Date(modelRun).toLocaleString() })}</p>{/if}

      <button type="button" aria-pressed={picking} onclick={togglePick}>
        {picking ? m.plandata_picking() : m.plandata_pick()}
      </button>

      <h4>{m.plandata_best()}</h4>
      {#if ranked.length}
        <ol class="best">
          {#each ranked.slice(0, 8) as r (r.zone.id)}
            <li>
              <button type="button" aria-pressed={r.zone.id === picked} onclick={() => (picked = r.zone.id)}>
                <strong>{km(r.score.open)}</strong>
                <span>{r.zone.lat.toFixed(3)}, {r.zone.lon.toFixed(3)}</span>
                {#if r.score.window}<span class="muted">
                    {clock(r.score.window.from)}-{clock(r.score.window.to)}
                  </span>{/if}
                {#each r.score.warnings as w (w)}<span class="tag">{WARN[w]()}</span>{/each}
              </button>
            </li>
          {/each}
        </ol>
      {:else if loading === 0}
        <p class="muted">{m.plandata_none()}</p>
      {/if}

      {#if detail}
        <section aria-label={m.plandata_zone({ lat: detail.zone.lat.toFixed(3), lon: detail.zone.lon.toFixed(3) })}>
          <h4>{m.plandata_zone({ lat: detail.zone.lat.toFixed(3), lon: detail.zone.lon.toFixed(3) })}</h4>
          <p>
            {m.plandata_open({ distance: km(detail.score.open) })}, {m.plandata_triangle({
              distance: km(detail.score.triangle)
            })}
          </p>
          {#if detail.score.window}
            <p>{m.plandata_window({ from: clock(detail.score.window.from), to: clock(detail.score.window.to) })}</p>
          {/if}
          <p>
            {m.plandata_climb({ speed: formatSpeed(detail.score.climb, unitPrefs.units) })},
            {m.plandata_ceiling({ height: formatAlt(detail.score.ceiling, unitPrefs.units) })}
          </p>
          {#each detail.score.warnings as w (w)}<p class="warn">{WARN[w]()}</p>{/each}
          {#if bars}
            <svg viewBox="0 0 {bars.length * BAR} 64" role="img" aria-label={m.plandata_chart()}>
              {#each bars as b (b.x)}
                <g>
                  <title>{b.label}</title>
                  <rect x={b.x + 1} y={40 - b.h} width={BAR - 2} height={b.h} class:flyable={b.flyable} class="bar" />
                  {#each b.clouds as c, row (row)}
                    <rect
                      x={b.x + 1}
                      y={44 + row * 6}
                      width={BAR - 2}
                      height="5"
                      class="cloud"
                      style:opacity={c / 100}
                    />
                  {/each}
                </g>
              {/each}
            </svg>
            <p class="muted">{m.plandata_chart_note()}</p>
          {/if}
          <button type="button" onclick={() => launch(detail)}>
            {launched ? m.plandata_launched() : m.plandata_launch()}
          </button>
        </section>
      {/if}
    </fieldset>
  {/if}

  {#if valleyOn}
    <fieldset>
      <legend>{m.plandata_valley()}</legend>
      <label>
        <span>{m.plandata_hour({ hour: String(hour).padStart(2, '0') })}</span>
        <input type="range" min="0" max="23" step="1" bind:value={hour} />
      </label>
      <p class="muted">
        {ridgeWind === null
          ? m.plandata_ridge_none()
          : m.plandata_ridge({ speed: formatSpeed(ridgeWind, unitPrefs.units) })}
      </p>
      <ul class="legend" aria-label={m.plandata_legend_valley()}>
        {#each BREEZE_COLORS as c, i (c)}
          <li><span class="swatch" style:background={c}></span>≥{formatSpeed(BREEZE_STEPS[i], unitPrefs.units)}</li>
        {/each}
      </ul>
      <p aria-live="polite">
        {#if hovered}{(ridgeWind === null ? m.plandata_hover_unknown : m.plandata_hover)({
            speed: formatSpeed(hovered.speed, unitPrefs.units),
            regime: hovered.regime === 'up' ? m.plandata_up() : m.plandata_down()
          })}{:else}&nbsp;{/if}
      </p>
      {#if offset === undefined}<p class="muted">{m.plandata_solar_unknown()}</p>{/if}
      <p class="muted">{m.plandata_valley_note()}</p>
    </fieldset>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-md);
  }
  .warn {
    margin: 0;
    padding-left: var(--space-2);
    border-left: 3px solid var(--warning, #f5a524);
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  .switch {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .days {
    display: flex;
    gap: var(--space-1);
    overflow-x: auto;
  }
  .days button {
    flex: 0 0 auto;
  }
  button[aria-pressed='true'] {
    outline: 2px solid var(--accent, #ffd400);
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  h4,
  p {
    margin: 0;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm, 12px);
  }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 4px;
    vertical-align: middle;
  }
  .best {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .best button {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    width: 100%;
    text-align: left;
  }
  .tag {
    color: var(--warning, #f5a524);
  }
  svg {
    width: 100%;
    height: auto;
  }
  .bar {
    fill: var(--muted);
  }
  .bar.flyable {
    fill: var(--ok, #30a46c);
  }
  .cloud {
    fill: var(--text, #888);
  }
</style>
