<script lang="ts">
  import { destination, type LatLon } from '@linogics/updraft-analysis/domain/geo';
  import { onMount } from 'svelte';

  import { m } from '#lib/paraglide/messages';
  import type { MapService, PlanService, TerrainService } from '#lib/plugins/api';
  import { formatAlt, formatSpeed, UNIT_PRESETS } from '#lib/ui/units';

  import FoehnSection from './FoehnSection.svelte';
  import {
    cloudBase,
    daysOf,
    daySummary,
    type Forecast,
    gridAround,
    type GridPoint,
    hoursOf,
    loadForecast,
    loadWindGrid,
    type Reason
  } from './forecast';
  import { addPlace, loadPlaces, type Place, removePlace } from './places';

  let {
    plan,
    map,
    terrain,
    overlay,
    center
  }: {
    plan: PlanService;
    map: MapService;
    terrain: TerrainService;
    overlay: HTMLElement;
    center: () => LatLon | null;
  } = $props();

  let points = $state<ReturnType<PlanService['points']>>([]);
  let units = $state<ReturnType<PlanService['units']>>(UNIT_PRESETS.metric);
  let places = $state<Place[]>(loadPlaces());
  /** A saved place the user picked, else the route start or the map centre. */
  let chosen = $state<Place | null>(null);
  let mapCenter = $state<LatLon | null>(null);
  let forecast = $state.raw<Forecast | null>(null);
  let error = $state('');
  let day = $state('');
  let hourIndex = $state(13);
  let showWind = $state(false);
  let level = $state<850 | 700>(850);
  let grid = $state.raw<GridPoint[] | null>(null);
  let placeName = $state('');
  let viewTimer: ReturnType<typeof setTimeout> | undefined;

  const place = $derived<LatLon | null>(chosen ?? points[0] ?? mapCenter);
  // The map centre is rounded to 0.1 degrees so panning loads only now and then. Picked places keep 0.01.
  const key = $derived.by(() => {
    if (!place) return '';
    const digits = place === mapCenter ? 1 : 2;
    return `${place.lat.toFixed(digits)},${place.lon.toFixed(digits)}`;
  });

  onMount(() => {
    points = plan.points();
    units = plan.units();
    mapCenter = center();
    const stops = [
      plan.on('route', () => (points = plan.points())),
      plan.on('units', () => (units = plan.units())),
      map.on('view', () => {
        // Waits until the map stops moving.
        clearTimeout(viewTimer);
        viewTimer = setTimeout(() => (mapCenter = center()), 600);
      })
    ];

    return () => {
      clearTimeout(viewTimer);
      stops.forEach((stop) => stop());
      map.removeLayer('wind');
    };
  });

  $effect(() => {
    if (!key) return;
    const [lat, lon] = key.split(',').map(Number);
    let alive = true;
    error = '';
    forecast = null;
    loadForecast(lat, lon)
      .then((f) => {
        if (!alive) return;
        forecast = f;
        if (!daysOf(f).includes(day)) day = daysOf(f)[0] ?? '';
      })
      .catch((err: unknown) => {
        if (alive) error = err instanceof Error ? err.message : String(err);
      });
    return () => (alive = false);
  });

  const ground = $derived(forecast && Number.isFinite(forecast.elevation) ? forecast.elevation : NaN);
  const days = $derived(
    forecast ? daysOf(forecast).map((d) => ({ day: d, ...daySummary(hoursOf(forecast!, d), ground) })) : []
  );
  const hours = $derived(forecast && day ? hoursOf(forecast, day) : []);
  const hour = $derived(hours[Math.min(hourIndex, hours.length - 1)]);

  // Wind arrows on a grid around the place, for the chosen level and hour.
  $effect(() => {
    if (!showWind || !key) {
      grid = null;
      return;
    }

    const [lat, lon] = key.split(',').map(Number);
    let alive = true;
    loadWindGrid(gridAround(lat, lon))
      .then((g) => alive && (grid = g))
      .catch(() => alive && (grid = null));
    return () => (alive = false);
  });

  $effect(() => {
    const time = hour?.time;
    if (!showWind || !grid || !time) {
      map.removeLayer('wind');
      return;
    }

    const lines = grid.flatMap((g) => {
      const i = g.times.indexOf(time);
      const speed = g.speed[level][i];
      const from = g.dir[level][i];
      if (i < 0 || !Number.isFinite(speed) || !Number.isFinite(from)) return [];
      // The arrow points where the wind blows to, 1 km per m/s.
      const to = (from + 180) % 360;
      const tip = destination(g, to, Math.max(500, speed * 1000));
      const head = (side: number) => destination(tip, (to + 180 + side) % 360, Math.max(300, speed * 300));
      return [
        [g, tip],
        [head(-30), tip, head(30)]
      ].map((pts) => ({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: pts.map((p) => [p.lon, p.lat]) }
      }));
    });
    map.setLayer('wind', { type: 'FeatureCollection', features: lines }, { color: '#4fc3f7', width: 2 });
  });

  function save() {
    if (!place || !placeName.trim()) return;
    places = addPlace({ name: placeName.trim(), lat: place.lat, lon: place.lon });
    chosen = places.at(-1) ?? null;
    placeName = '';
  }

  const REASONS: Record<Reason, () => string> = {
    wind: () => m.forecast_reason_wind(),
    gust: () => m.forecast_reason_gust(),
    windAloft: () => m.forecast_reason_aloft(),
    rain: () => m.forecast_reason_rain(),
    storm: () => m.forecast_reason_storm(),
    missing: () => m.forecast_reason_missing()
  };
  const LEVEL = { good: () => m.forecast_good(), marginal: () => m.forecast_marginal(), poor: () => m.forecast_poor() };

  const speed = (v: number) => (Number.isFinite(v) ? formatSpeed(v, units) : '-');
  const alt = (v: number) => (Number.isFinite(v) ? formatAlt(v, units) : '-');
  const dir = (v: number) => (Number.isFinite(v) ? `${Math.round(v)}°` : '');
  const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v)}%` : '-');
  const weekday = (d: string) =>
    new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });

  const W = 200;
  const H = 160;
  /** Temperature and dew point by height for the chosen hour. */
  const sounding = $derived.by(() => {
    const s = hour?.sounding.filter((x) => Number.isFinite(x.height) && Number.isFinite(x.temp)) ?? [];
    if (s.length < 2) return null;
    const zs = s.map((x) => x.height);
    const ts = s.flatMap((x) => [x.temp, x.dew]).filter(Number.isFinite);
    const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
    const [t0, t1] = [Math.min(...ts) - 2, Math.max(...ts) + 2];
    const x = (t: number) => ((t - t0) / (t1 - t0)) * W;
    const y = (z: number) => H - ((z - z0) / (z1 - z0 || 1)) * H;
    const line = (f: (p: (typeof s)[number]) => number) =>
      s
        .filter((p) => Number.isFinite(f(p)))
        .map((p) => `${x(f(p)).toFixed(1)},${y(p.height).toFixed(1)}`)
        .join(' ');
    return { temp: line((p) => p.temp), dew: line((p) => p.dew), z0, z1, t0, t1 };
  });
</script>

<div class="grid">
  <div class="where">
    <label>
      <span>{m.forecast_place()}</span>
      <select
        aria-label={m.forecast_place()}
        value={chosen ? places.indexOf(chosen) : -1}
        onchange={(e) => (chosen = places[Number(e.currentTarget.value)] ?? null)}
      >
        <option value={-1}>{points.length ? m.forecast_route_start() : m.forecast_map_centre()}</option>
        {#each places as p, i (i)}<option value={i}>{p.name}</option>{/each}
      </select>
    </label>
    {#if chosen}
      <button
        type="button"
        onclick={() => {
          places = removePlace(chosen!);
          chosen = null;
        }}
      >
        {m.forecast_forget()}
      </button>
    {:else}
      <form
        class="save"
        onsubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input aria-label={m.forecast_place_name()} placeholder={m.forecast_place_name()} bind:value={placeName} />
        <button type="submit" disabled={!placeName.trim() || !place}>{m.forecast_save()}</button>
      </form>
    {/if}
  </div>

  {#if error}
    <p class="muted" role="alert">{m.forecast_failed({ message: error })}</p>
  {:else if !forecast}
    <p class="muted" aria-live="polite">{m.forecast_loading()}</p>
  {:else}
    <div class="days" role="group" aria-label={m.forecast_days()}>
      {#each days as d (d.day)}
        <button type="button" aria-pressed={d.day === day} class="day {d.level}" onclick={() => (day = d.day)}>
          <strong>{weekday(d.day)}</strong>
          <span>{speed(d.wind10)} {dir(d.dir10)}</span>
          <span>{m.forecast_at_1500({ wind: speed(d.wind1500) })}</span>
          <span>{m.forecast_base({ height: alt(d.cloudBase) })}</span>
          <span>{m.forecast_rain_chance({ chance: pct(d.rainChance) })}</span>
          <span>{m.forecast_thermals({ height: alt(d.thermalTop) })}</span>
          <span class="level">{LEVEL[d.level]()}</span>
        </button>
      {/each}
    </div>

    {#each days.filter((d) => d.day === day) as d (d.day)}
      <p class="hint {d.level}">
        {LEVEL[d.level]()}{#if d.reasons.length}: {d.reasons.map((r) => REASONS[r]()).join(', ')}{/if}.
        {m.forecast_guide_only()}
      </p>
    {/each}

    {#if place}
      <FoehnSection {place} route={points} {day} {units} {map} {terrain} {overlay} />
    {/if}

    <div class="table" role="region" aria-label={m.forecast_hourly()}>
      <table>
        <thead>
          <tr>
            <th scope="col">{m.forecast_hour()}</th>
            <th scope="col">{m.forecast_surface()}</th>
            <th scope="col">{m.forecast_gust()}</th>
            <th scope="col">850 hPa</th>
            <th scope="col">700 hPa</th>
            <th scope="col">°C</th>
            <th scope="col">{m.forecast_clouds()}</th>
            <th scope="col">{m.forecast_blh()}</th>
            <th scope="col">CAPE</th>
            <th scope="col">{m.forecast_rain()}</th>
          </tr>
        </thead>
        <tbody>
          {#each hours as h, i (h.time)}
            <tr class:sel={hour === h}>
              <th scope="row">
                <button type="button" aria-pressed={hour === h} onclick={() => (hourIndex = i)}>
                  {h.time.slice(11, 16)}
                </button>
              </th>
              <td>{speed(h.wind10)} {dir(h.dir10)}</td>
              <td>{speed(h.gust)}</td>
              <td>{speed(h.wind850)} {dir(h.dir850)}</td>
              <td>{speed(h.wind700)} {dir(h.dir700)}</td>
              <td>{Number.isFinite(h.temp) ? Math.round(h.temp) : '-'}</td>
              <td>{pct(h.cloudLow)} / {pct(h.cloudMid)} / {pct(h.cloudHigh)}</td>
              <td>{alt(h.blh)}</td>
              <td>{Number.isFinite(h.cape) ? Math.round(h.cape) : '-'}</td>
              <td>{Number.isFinite(h.rain) ? h.rain.toFixed(1) : '-'} mm, {pct(h.rainChance)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    {#if hour}
      <section aria-label={m.forecast_sounding({ time: hour.time.slice(11, 16) })}>
        <strong>{m.forecast_sounding({ time: hour.time.slice(11, 16) })}</strong>
        <span class="muted">{m.forecast_base({ height: alt(ground + cloudBase(hour)) })}</span>
        {#if sounding}
          <svg viewBox="0 0 {W} {H}" role="img" aria-label={m.forecast_sounding_chart()}>
            <polyline points={sounding.temp} class="temp" />
            <polyline points={sounding.dew} class="dew" />
            <text x="2" y={H - 4}>{alt(sounding.z0)}</text>
            <text x="2" y="12">{alt(sounding.z1)}</text>
            <text x={W - 2} y={H - 4} text-anchor="end">{Math.round(sounding.t0)}…{Math.round(sounding.t1)} °C</text>
          </svg>
          <p class="legend muted">
            <span class="key temp-key"></span>{m.forecast_temperature()}
            <span class="key dew-key"></span>{m.forecast_dew_point()}
          </p>
        {/if}
      </section>
    {/if}

    <fieldset>
      <legend>{m.forecast_wind_map()}</legend>
      <label class="switch"><input type="checkbox" bind:checked={showWind} /> {m.forecast_show_wind()}</label>
      <label>
        <span>{m.forecast_level()}</span>
        <select bind:value={level}>
          <option value={850}>850 hPa (~1500 m)</option>
          <option value={700}>700 hPa (~3000 m)</option>
        </select>
      </label>
    </fieldset>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-md);
  }
  .where,
  .save {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: end;
  }
  .save input {
    width: 12ch;
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .switch {
    display: flex;
    align-items: center;
  }
  .days {
    display: flex;
    gap: var(--space-1);
    overflow-x: auto;
  }
  .day {
    display: grid;
    flex: 0 0 auto;
    gap: 2px;
    min-width: 9ch;
    padding: var(--space-1);
    text-align: left;
    font-size: var(--text-sm, 12px);
    border-top: 3px solid var(--ok, #30a46c);
  }
  .day[aria-pressed='true'] {
    outline: 2px solid var(--accent, #ffd400);
  }
  .marginal {
    border-color: var(--warning, #f5a524);
  }
  .poor {
    border-color: var(--danger, #e5484d);
  }
  .hint {
    margin: 0;
    padding-left: var(--space-2);
    border-left: 3px solid var(--ok, #30a46c);
  }
  .table {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm, 12px);
  }
  th,
  td {
    padding: 2px var(--space-1);
    white-space: nowrap;
    text-align: right;
  }
  tr.sel {
    background: var(--hover, rgb(255 255 255 / 0.06));
  }
  tbody th button {
    min-height: 0;
    padding: 0 var(--space-1);
  }
  svg {
    width: 100%;
    height: auto;
    font-size: 10px;
    fill: var(--muted);
  }
  .temp,
  .dew {
    fill: none;
    stroke-width: 2;
  }
  .temp {
    stroke: var(--danger, #e5484d);
  }
  .dew {
    stroke: #4fc3f7;
  }
  .legend {
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .key {
    display: inline-block;
    width: 14px;
    margin-left: var(--space-2);
    border-top: 2px solid;
  }
  .temp-key {
    border-color: var(--danger, #e5484d);
  }
  .dew-key {
    border-color: #4fc3f7;
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
</style>
