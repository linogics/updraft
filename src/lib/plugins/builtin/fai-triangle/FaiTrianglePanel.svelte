<script lang="ts">
  import { bearing, headingDelta, type LatLon } from '@linogics/updraft-analysis/domain/geo';
  import { FAI_MIN_SHARE, faiSector, suggestTriangle, triangleSides } from '@linogics/updraft-analysis/xc/triangle';
  import { onMount } from 'svelte';

  import { m } from '#lib/paraglide/messages';
  import type { MapService, PlanService } from '#lib/plugins/api';
  import { formatDistance, toDistance, UNIT_LABELS, UNIT_PRESETS } from '#lib/ui/units';

  let { plan, map, center }: { plan: PlanService; map: MapService; center: () => LatLon | null } = $props();

  let points = $state<ReturnType<PlanService['points']>>([]);
  /** The route as the map shows it, so the sector follows a dragged point. */
  let live = $state<ReturnType<PlanService['draft']>>([]);
  let units = $state<ReturnType<PlanService['units']>>(UNIT_PRESETS.metric);
  let on = $state(false);
  let size = $state(60);
  let direction = $state(0);

  onMount(() => {
    points = plan.points();
    live = plan.draft();
    units = plan.units();
    const stops = [
      plan.on('route', () => {
        points = plan.points();
        // With the switch on, a third point closes the triangle.
        if (on && points.length === 3) plan.setRoute([...points, points[0]]);
      }),
      plan.on('draft', () => (live = plan.draft())),
      plan.on('units', () => (units = plan.units()))
    ];
    return () => stops.forEach((stop) => stop());
  });

  const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;
  const closed = $derived(points.length === 4 && same(points[0], points[3]));
  const tri = $derived(live.length >= 3 ? triangleSides(live[0], live[1], live[2]) : null);
  const unit = $derived(UNIT_LABELS.distance[units.distance]);
  const NAMES = ['AB', 'BC', 'CA'];

  function toggle(next: boolean) {
    on = next;
    const [a, b, c] = points;
    if (next && points.length === 3) plan.setRoute([a, b, c, a]);
    if (!next && closed) plan.setRoute([a, b, c]);
  }

  function suggest() {
    const start = points[0] ?? center();
    if (!start || !(size > 0)) return;
    if (points.length > 1 && !confirm(m.fai_replace())) return;
    on = true;
    plan.setRoute(suggestTriangle(start, size / toDistance(1, units.distance), direction));
  }

  // The area where C keeps the triangle FAI. With C placed, only the side it is on.
  $effect(() => {
    if (!on || live.length < 2) {
      map.removeLayer('sector');
      return;
    }

    const [a, b, c] = live;
    let rings = faiSector(a, b);
    if (rings.length && c && !same(c, a)) rings = [rings[headingDelta(bearing(a, b), bearing(a, c)) < 0 ? 0 : 1]];
    map.setLayer(
      'sector',
      {
        type: 'FeatureCollection',
        features: rings.map((r) => ({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [r.map((p) => [p.lon, p.lat])] }
        }))
      },
      { color: '#2ecc71', fill: '#2ecc71', fillOpacity: 0.15, width: 1.5, dash: [2, 2] }
    );
  });
</script>

<div class="grid">
  <label class="switch">
    <input type="checkbox" {...{ switch: true }} checked={on} onchange={(e) => toggle(e.currentTarget.checked)} />
    {m.fai_switch()}
  </label>

  {#if tri}
    <ul>
      {#each tri.sides as side, i (i)}
        <li class:short={tri.shares[i] < FAI_MIN_SHARE}>
          {NAMES[i]}
          {formatDistance(side, units)}, {Math.round(tri.shares[i] * 100)} %
          {#if tri.shares[i] < FAI_MIN_SHARE}<span>{m.fai_short()}</span>{/if}
        </li>
      {/each}
    </ul>
    <p class="muted">
      {tri.fai ? m.fai_valid({ distance: formatDistance(tri.total, units) }) : m.fai_invalid()}
    </p>
  {:else}
    <p class="muted">{m.fai_hint()}</p>
  {/if}

  <fieldset>
    <legend>{m.fai_suggest_title()}</legend>
    <label>
      {m.fai_size({ unit })}
      <input type="number" min="1" step="any" bind:value={size} />
    </label>
    <label>
      {m.fai_direction()}
      <input type="number" min="0" max="359" step="1" bind:value={direction} />
    </label>
    <button type="button" onclick={suggest}>{m.fai_suggest()}</button>
  </fieldset>
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-3);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
  }
  .short {
    color: var(--danger, #e5484d);
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
  }
  label:not(.switch) {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  input[type='number'] {
    width: 100%;
    box-sizing: border-box;
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
