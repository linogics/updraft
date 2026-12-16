<script lang="ts">
  import { bearing } from '@linogics/updraft-analysis/domain/geo';
  import { onMount } from 'svelte';

  import { fetchQnh } from '#lib/airspace/qnh';
  import { m } from '#lib/paraglide/messages';
  import type {
    Airspace,
    AirspaceService,
    GlideService,
    MapService,
    PlanService,
    TerrainSample,
    TerrainService
  } from '#lib/plugins/api';
  import { formatAlt, formatDistance, UNIT_PRESETS } from '#lib/ui/units';

  import {
    airspaceBoxes,
    bboxOf,
    boxesOf,
    checkLegs,
    glideLine,
    joinLegs,
    maxLegal,
    nearestOnMap,
    type RouteSample,
    sampleAtDistance,
    slice,
    unique
  } from './profile';

  let {
    plan,
    terrain,
    airspace,
    glide,
    map
  }: {
    plan: PlanService;
    terrain: TerrainService;
    airspace: AirspaceService;
    glide: GlideService;
    map: MapService;
  } = $props();

  /** Terrain sample step in m. */
  const STEP = 100;

  let points = $state<ReturnType<PlanService['points']>>([]);
  let units = $state<ReturnType<PlanService['units']>>(UNIT_PRESETS.metric);
  let inputs = $state<ReturnType<GlideService['inputs']>>();
  let legs = $state.raw<TerrainSample[][] | null>(null);
  let spaces = $state.raw<Airspace[]>([]);
  let terrainError = $state(false);
  let airspaceError = $state(false);
  /** Sea level pressure of the planned day at the middle of the route, undefined until it loads or when it cannot. */
  let qnh = $state<number | undefined>();
  let hover = $state<number | null>(null);
  let picked = $state<number | null>(null);
  /** The hover comes from the pointer on the map, so leaving the route clears it. */
  let mapHover = false;
  /** Set while the pick mode holds the map clicks. It gives them back. */
  let release = $state.raw<(() => void) | undefined>();
  /** How near to the route line a click or the pointer counts, in px. */
  const NEAR = 12;
  const NEAR_CLICK = 20;

  /** The sample of the route line under a place on the map, or null. */
  function sampleOnMap(p: { lat: number; lon: number } | null, maxPx: number) {
    const at = p && map.project(p);
    return at && route ? nearestOnMap(route.samples, (s) => map.project(s), at, maxPx) : null;
  }

  function togglePick() {
    release = release ? void release() : map.claimClicks();
  }
  let request = 0;
  let airspaceRequest = 0;
  let qnhRequest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Loads the ground of every leg and the airspaces around the route after a short pause, so quick edits load once. */
  function load() {
    const id = ++request;
    const pts = points;
    legs = null;
    picked = null;
    show(null);
    terrainError = false;
    clearTimeout(timer);
    if (pts.length < 2) {
      // Without a route there is nothing to pick, and the clicks must add points again.
      if (release) togglePick();
      return;
    }

    timer = setTimeout(() => {
      Promise.all(pts.slice(1).map((p, i) => terrain.profile(pts[i], p, STEP)))
        .then((l) => {
          if (id !== request) return;
          legs = l;
          pickSelected();
        })
        .catch(() => id === request && (terrainError = true));
      loadAirspace(pts);
      loadQnh(pts);
    }, 300);
  }

  /** The pressure at midday UTC of the planned day, now for a plan without one. */
  function loadQnh(pts = points) {
    const id = ++qnhRequest;
    qnh = undefined;
    if (pts.length < 2) return;
    const [w, s, e, n] = bboxOf(pts, 0);
    const date = plan.date();
    const time = date ? Date.parse(`${date}T12:00Z`) : Date.now();
    void fetchQnh((s + n) / 2, (w + e) / 2, time).then((v) => id === qnhRequest && (qnh = v));
  }

  /** Airspaces in boxes of at most 3 degrees, so long routes keep theirs. Late answers are dropped. */
  function loadAirspace(pts = points) {
    const id = ++airspaceRequest;
    if (pts.length < 2) return;
    Promise.all(boxesOf(bboxOf(pts)).map((b) => airspace.features(b)))
      .then((parts) => {
        if (id !== airspaceRequest) return;
        spaces = unique(parts.flat());
        airspaceError = false;
      })
      .catch(() => {
        if (id !== airspaceRequest) return;
        spaces = [];
        airspaceError = true;
      });
  }

  /** A route point selected on the map picks the slice there, also when it was selected while the profile loaded. */
  function pickSelected() {
    const i = plan.selected();
    if (i !== null && route?.turns[i] !== undefined) picked = sampleAtDistance(route.samples, route.turns[i]);
  }

  function hoverMap() {
    const i = sampleOnMap(map.pointer(), NEAR);
    if (i === null && !mapHover) return;
    mapHover = i !== null;
    show(i);
  }

  onMount(() => {
    points = plan.points();
    units = plan.units();
    inputs = glide.inputs();
    load();
    const stops = [
      plan.on('route', () => {
        points = plan.points();
        load();
      }),
      plan.on('units', () => (units = plan.units())),
      plan.on('date', () => loadQnh()),
      glide.on('change', () => (inputs = glide.inputs())),
      airspace.on('change', () => loadAirspace()),
      plan.on('select', pickSelected),
      // The pointer near the route line on the map moves the chart cursor, also when the map moves under it.
      map.on('move', hoverMap),
      map.on('view', hoverMap),
      map.on('click', () => {
        const i = release ? sampleOnMap(map.lastClick(), NEAR_CLICK) : null;
        if (i !== null) picked = i;
      })
    ];

    return () => {
      clearTimeout(timer);
      stops.forEach((stop) => stop());
      release?.();
      map.removeLayer('cursor');
    };
  });

  const height: AirspaceService['height'] = (limit, ground) => airspace.height(limit, ground, qnh);
  const route = $derived(legs ? joinLegs(legs) : null);
  const boxes = $derived(route ? airspaceBoxes(route.samples, spaces, height) : []);
  const legal = $derived(route ? maxLegal(route.samples, boxes) : []);
  const ratios = $derived.by(() => {
    void inputs;
    return points.slice(1).map((p, i) => glide.ratio(bearing(points[i], p)));
  });
  const walk = $derived(points.slice(1).map((p) => !!p.walk));
  const line = $derived(route && inputs ? glideLine(route.samples, inputs.altitude, ratios, walk) : []);
  const checks = $derived(
    route && inputs ? checkLegs(route.samples, line, points.length - 1, inputs.margin, spaces, height, walk) : []
  );

  const W = 320;
  const H = 160;
  /** Scales of the chart. Airspace ceilings above the top are cut off. */
  const view = $derived.by(() => {
    if (!route?.samples.length) return null;
    const ground = route.samples.map((s) => s.height);
    const lo = Math.min(...ground);
    const hi = Math.max(...ground, inputs?.altitude ?? 0) + 300;
    const total = route.samples.at(-1)!.distance || 1;
    return {
      x: (d: number) => (d / total) * W,
      y: (h: number) => H - ((Math.min(hi, Math.max(lo, h)) - lo) / (hi - lo || 1)) * H,
      hi
    };
  });

  const path = (xs: number[], ys: number[]) => xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');

  const terrainShape = $derived.by(() => {
    if (!view || !route) return '';
    const s = route.samples;
    return `0,${H} ${path(
      s.map((p) => view.x(p.distance)),
      s.map((p) => view.y(p.height))
    )} ${W},${H}`;
  });

  const boxShapes = $derived(
    view && route
      ? boxes.map((b) => {
          const s = route.samples.slice(b.from, b.to + 1);
          const xs = s.map((p) => view.x(p.distance));
          return {
            color: b.airspace.color,
            name: b.airspace.name,
            points: `${path(
              xs,
              b.floor.map((h) => view.y(h))
            )} ${path(xs.toReversed(), b.ceiling.map((h) => view.y(h)).toReversed())}`
          };
        })
      : []
  );

  /** The legal ceiling as separate runs where it exists. */
  const legalRuns = $derived.by(() => {
    if (!view || !route) return [];
    const runs: string[] = [];
    let run: string[] = [];
    route.samples.forEach((s, i) => {
      const h = legal[i];
      if (h === null) {
        if (run.length > 1) runs.push(run.join(' '));
        run = [];
      } else run.push(`${view.x(s.distance).toFixed(1)},${view.y(h).toFixed(1)}`);
    });
    if (run.length > 1) runs.push(run.join(' '));
    return runs;
  });

  /** The glide as separate runs, broken at walk legs. */
  const glideRuns = $derived.by(() => {
    if (!view || !route) return [];
    const runs: string[][] = [[]];
    route.samples.forEach((s, i) => {
      if (walk[s.leg]) runs.push([]);
      else if (Number.isFinite(line[i])) {
        runs.at(-1)!.push(`${view.x(s.distance).toFixed(1)},${view.y(line[i]).toFixed(1)}`);
      }
    });
    return runs.filter((r) => r.length > 1).map((r) => r.join(' '));
  });

  const sampleAt = (e: MouseEvent): number | null => {
    if (!route || !view) return null;
    const box = (e.currentTarget as SVGElement).getBoundingClientRect();
    return sampleAtDistance(route.samples, ((e.clientX - box.left) / box.width) * route.samples.at(-1)!.distance);
  };

  function show(i: number | null) {
    hover = i;
    const s = i === null ? null : route?.samples[i];
    if (!s) return map.removeLayer('cursor');
    map.setLayer(
      'cursor',
      { type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] } },
      { color: '#ffffff', radius: 6 }
    );
  }

  const layers = $derived.by((): ReturnType<typeof slice> => {
    const s: RouteSample | undefined = picked === null ? undefined : route?.samples[picked];
    return s ? slice(s, s.height, spaces, height) : [];
  });

  const STATUS = {
    ok: () => m.profile_ok(),
    close: () => m.profile_close(),
    low: () => m.profile_low(),
    walk: () => m.profile_walk()
  } as const;
</script>

<div class="grid">
  {#if points.length < 2}
    <p class="muted">{m.profile_hint()}</p>
  {:else if terrainError}
    <p class="muted" role="alert">{m.profile_terrain_failed()}</p>
  {:else if !route || !view}
    <p class="muted" aria-live="polite">{m.profile_loading()}</p>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
    <svg
      viewBox="0 0 {W} {H}"
      role="img"
      aria-label={m.profile_chart()}
      onmousemove={(e) => show(sampleAt(e))}
      onmouseleave={() => show(null)}
      onclick={(e) => (picked = sampleAt(e))}
    >
      {#each boxShapes as b, i (i)}
        <polygon points={b.points} fill={b.color} fill-opacity="0.2" stroke={b.color}><title>{b.name}</title></polygon>
      {/each}
      <polygon points={terrainShape} class="ground" />
      {#each route.turns as d, i (i)}
        <line x1={view.x(d)} x2={view.x(d)} y1="0" y2={H} class="turn" />
      {/each}
      {#each legalRuns as r, i (i)}
        <polyline points={r} class="legal" />
      {/each}
      {#each glideRuns as r, i (i)}
        <polyline points={r} class="glide" />
      {/each}
      {#if hover !== null && route.samples[hover]}
        <line
          x1={view.x(route.samples[hover].distance)}
          x2={view.x(route.samples[hover].distance)}
          y1="0"
          y2={H}
          class="cursor"
        />
      {/if}
    </svg>
    <label class="pick">
      <span>{m.profile_point()}</span>
      <input
        type="range"
        min="0"
        max={route.samples.length - 1}
        value={picked ?? 0}
        oninput={(e) => {
          picked = Number(e.currentTarget.value);
          show(picked);
        }}
      />
    </label>
    <p class="legend muted">
      <span class="key glide-key"></span>{m.profile_glide()}
      <span class="key legal-key"></span>{m.profile_legal()}
      · {qnh === undefined ? m.profile_qnh_standard() : m.profile_qnh({ hpa: Math.round(qnh) })}
      {#if hover !== null && route.samples[hover]}
        · {formatDistance(route.samples[hover].distance, units)}, {formatAlt(route.samples[hover].height, units)}
      {/if}
    </p>

    {#if airspaceError}
      <p class="muted" role="alert">{m.profile_airspace_failed()}</p>
    {/if}

    <ol class="legs">
      {#each checks as c, i (i)}
        <li class={c.status}>
          <strong>{m.profile_leg({ n: i + 1 })}</strong>
          {#if c.status !== 'walk'}
            <span>
              {Number.isFinite(c.arrival)
                ? m.profile_arrival({ height: formatAlt(c.arrival, units) })
                : m.profile_unflyable()}
            </span>
          {/if}
          <span class="status">{STATUS[c.status]()}</span>
          {#if c.through.length}
            <span class="warn">{m.profile_through({ names: c.through.join(', ') })}</span>
          {/if}
          {#if c.near.length}
            <span class="warn">{m.profile_near({ names: c.near.join(', ') })}</span>
          {/if}
        </li>
      {/each}
    </ol>

    {#if picked !== null}
      <section aria-label={m.profile_slice_title()}>
        <strong>{m.profile_slice_title()}</strong>
        <span class="muted">{formatDistance(route.samples[picked].distance, units)}</span>
        {#if layers.length}
          <ul>
            {#each layers.toReversed() as l, i (i)}
              <li>
                <span class="swatch" style:background={l.airspace.color}></span>
                {l.airspace.name || l.airspace.class}: {formatAlt(l.floor, units)} - {formatAlt(l.ceiling, units)}
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">{m.profile_no_airspace()}</p>
        {/if}
      </section>
    {:else}
      <p class="muted">{m.profile_slice_hint()}</p>
    {/if}
  {/if}
  <!-- Outside the states above, the clicks it holds must always be given back. -->
  {#if points.length >= 2}
    <button type="button" aria-pressed={!!release} onclick={togglePick}>{m.profile_pick()}</button>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-md);
  }
  svg {
    width: 100%;
    height: auto;
    cursor: crosshair;
    background: var(--surface-2, transparent);
  }
  .ground {
    fill: var(--muted);
    opacity: 0.45;
  }
  .turn {
    stroke: var(--border);
    stroke-dasharray: 2 2;
  }
  .legal {
    fill: none;
    stroke: var(--danger, #e5484d);
    stroke-width: 1.5;
    stroke-dasharray: 4 2;
  }
  .glide {
    fill: none;
    stroke: var(--accent, #ffd400);
    stroke-width: 2;
  }
  .cursor {
    stroke: var(--text);
    stroke-width: 1;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    align-items: center;
    margin: 0;
  }
  .key {
    display: inline-block;
    width: 14px;
    height: 0;
    margin-left: var(--space-2);
    border-top: 2px solid;
  }
  .glide-key {
    border-color: var(--accent, #ffd400);
  }
  .legal-key {
    border-top-style: dashed;
    border-color: var(--danger, #e5484d);
  }
  .legs,
  ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .legs li {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    padding-left: var(--space-2);
    border-left: 3px solid var(--ok, #30a46c);
  }
  .legs li.close {
    border-color: var(--warning, #f5a524);
  }
  .legs li.walk {
    border-color: var(--muted);
    border-left-style: dashed;
  }
  .legs li.low {
    border-color: var(--danger, #e5484d);
  }
  .status {
    color: var(--muted);
  }
  .warn {
    flex-basis: 100%;
    color: var(--muted);
  }
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  .pick {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
</style>
