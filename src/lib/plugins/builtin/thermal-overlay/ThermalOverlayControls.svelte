<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { THERMAL_MONTHS, THERMAL_TIMES } from '#lib/thermals/prefs';
  import { thermalOverlayPrefs as prefs } from '#lib/thermals/prefs.svelte';

  const monthLabel = {
    all: m.thermal_month_all,
    jan: m.thermal_month_jan,
    apr: m.thermal_month_apr,
    jul: m.thermal_month_jul,
    oct: m.thermal_month_oct
  };
  const timeLabel = {
    all: m.thermal_time_all,
    '04': m.thermal_time_04,
    '07': m.thermal_time_07,
    '10': m.thermal_time_10
  };
</script>

<label class="switch">
  <input
    type="checkbox"
    {...{ switch: true }}
    checked={prefs.enabled}
    onchange={(e) => prefs.set({ enabled: e.currentTarget.checked })}
  />
  {m.thermal_overlay_enabled()}
</label>
<fieldset class="feature" disabled={!prefs.enabled}>
  <div class="fields">
    <label for="th-month">{m.thermal_month()}</label>
    <select
      id="th-month"
      value={prefs.month}
      onchange={(e) => prefs.set({ month: THERMAL_MONTHS.find((v) => v === e.currentTarget.value) })}
    >
      {#each THERMAL_MONTHS as v (v)}
        <option value={v}>{monthLabel[v]()}</option>
      {/each}
    </select>
    <label for="th-time">{m.thermal_time()}</label>
    <select
      id="th-time"
      value={prefs.time}
      onchange={(e) => prefs.set({ time: THERMAL_TIMES.find((v) => v === e.currentTarget.value) })}
    >
      {#each THERMAL_TIMES as v (v)}
        <option value={v}>{timeLabel[v]()}</option>
      {/each}
    </select>
    <label for="th-thermals">{m.thermal_thermals()}</label>
    <input
      id="th-thermals"
      type="checkbox"
      checked={prefs.thermals}
      onchange={(e) => prefs.set({ thermals: e.currentTarget.checked })}
    />
    <label for="th-thermals-opacity">{m.common_opacity()}</label>
    <input
      id="th-thermals-opacity"
      type="range"
      min="0.1"
      max="1"
      step="0.05"
      disabled={!prefs.thermals}
      value={prefs.thermalsOpacity}
      oninput={(e) => prefs.set({ thermalsOpacity: e.currentTarget.valueAsNumber })}
    />
    <label for="th-skyways">{m.thermal_skyways()}</label>
    <input
      id="th-skyways"
      type="checkbox"
      checked={prefs.skyways}
      onchange={(e) => prefs.set({ skyways: e.currentTarget.checked })}
    />
    <label for="th-skyways-opacity">{m.common_opacity()}</label>
    <input
      id="th-skyways-opacity"
      type="range"
      min="0.1"
      max="1"
      step="0.05"
      disabled={!prefs.skyways}
      value={prefs.skywaysOpacity}
      oninput={(e) => prefs.set({ skywaysOpacity: e.currentTarget.valueAsNumber })}
    />
  </div>
</fieldset>

<style>
  .fields {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    justify-items: start;
    gap: var(--space-2) var(--space-3);
  }
  .fields > select {
    min-width: 120px;
  }
  .fields > :global(input) {
    max-width: 100%;
  }
  .fields label {
    color: var(--muted);
  }
  .fields > input[type='range'] {
    justify-self: stretch;
  }
</style>
