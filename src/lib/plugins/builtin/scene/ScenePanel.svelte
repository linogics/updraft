<script lang="ts">
  import PublishScene from '#lib/components/studio/PublishScene.svelte';
  import { BASEMAP_IDS, EXAGGERATION } from '#lib/domain/scene';
  import { BASEMAPS } from '#lib/map/basemaps';
  import { m } from '#lib/paraglide/messages';
  import { WING_SCALE } from '#lib/state/colorPrefs';
  import { colorPrefs } from '#lib/state/colorPrefs.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { thermalPrefs } from '#lib/state/thermalPrefs.svelte';
  import { formatNumber } from '#lib/ui/format';

  let { studio }: { studio: StudioState } = $props();
</script>

<div class="fields">
  <label for="scene-map">{m.toolbar_map()}</label>
  <select id="scene-map" bind:value={studio.basemap}>
    {#each BASEMAP_IDS as id (id)}<option value={id}>{BASEMAPS[id].label()}</option>{/each}
  </select>
  <label for="scene-terrain" title={studio.ionAvailable ? undefined : m.toolbar_ion_hint()}>
    {m.toolbar_terrain()}
  </label>
  <select id="scene-terrain" bind:value={studio.terrain}>
    <option value="ion" disabled={!studio.ionAvailable}>
      {studio.ionAvailable ? m.toolbar_terrain_ion() : m.toolbar_terrain_ion_locked()}
    </option>
    <option value="terrarium">{m.toolbar_terrain_aws()}</option>
    <option value="none">{m.toolbar_terrain_flat()}</option>
  </select>
</div>

<div class="fields">
  <label for="view-exag">{m.view_height()}</label>
  <span class="range">
    <input
      id="view-exag"
      type="range"
      min={EXAGGERATION.min}
      max={EXAGGERATION.max}
      step={EXAGGERATION.step}
      bind:value={studio.exaggeration}
    />
    <output for="view-exag">{formatNumber(studio.exaggeration, 1)}×</output>
  </span>
  <label for="view-sun">{m.view_sun_lighting()}</label>
  <input id="view-sun" type="checkbox" bind:checked={studio.lighting} />
  <label for="view-labels">{m.view_pilot_names()}</label>
  <input id="view-labels" type="checkbox" bind:checked={studio.labels} />
  <label for="view-legend">{m.view_legend()}</label>
  <input
    id="view-legend"
    type="checkbox"
    checked={colorPrefs.value.legend}
    onchange={(e) => colorPrefs.set({ legend: e.currentTarget.checked })}
  />
  <label for="view-wind-arrows">{m.view_wind_arrows()}</label>
  <input
    id="view-wind-arrows"
    type="checkbox"
    checked={colorPrefs.value.windArrows}
    onchange={(e) => colorPrefs.set({ windArrows: e.currentTarget.checked })}
  />
  <label for="view-wing">{m.view_wing()}</label>
  <input
    id="view-wing"
    type="checkbox"
    checked={colorPrefs.value.showWing}
    onchange={(e) => colorPrefs.set({ showWing: e.currentTarget.checked })}
  />
  <label for="view-wing-size">{m.view_wing_size()}</label>
  <span class="range">
    <input
      id="view-wing-size"
      type="range"
      min={WING_SCALE.min}
      max={WING_SCALE.max}
      step="1"
      value={colorPrefs.value.wingScale}
      disabled={!colorPrefs.value.showWing}
      oninput={(e) => colorPrefs.set({ wingScale: e.currentTarget.valueAsNumber })}
    />
    <output for="view-wing-size">{colorPrefs.value.wingScale}×</output>
  </span>
  <label for="view-thermal-columns">{m.view_thermal_columns()}</label>
  <input
    id="view-thermal-columns"
    type="checkbox"
    checked={thermalPrefs.columns}
    onchange={(e) => thermalPrefs.set({ columns: e.currentTarget.checked, labels: thermalPrefs.labels })}
  />
  <label for="view-thermal-labels">{m.view_thermal_labels()}</label>
  <input
    id="view-thermal-labels"
    type="checkbox"
    checked={thermalPrefs.labels}
    onchange={(e) => thermalPrefs.set({ columns: thermalPrefs.columns, labels: e.currentTarget.checked })}
  />
</div>
<p class="hint">{m.view_hint_3d()}</p>

<PublishScene {studio} />

<style>
  .fields {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    justify-items: start;
    gap: var(--space-2) var(--space-3);
  }
  .fields + .fields {
    margin-top: var(--space-3);
  }
  label {
    color: var(--muted);
  }
  select {
    width: 100%;
  }
  .range {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    justify-self: stretch;
  }
  .range input {
    flex: 1;
    min-width: 0;
  }
  output {
    width: 36px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
