<script lang="ts">
  import { AIRSPACE_CLASSES } from '#lib/airspace/model';
  import { MAX_FLOOR_LIMIT } from '#lib/airspace/prefs';
  import { airspacePrefs as prefs } from '#lib/airspace/prefs.svelte';
  import { qnhState } from '#lib/airspace/qnh.svelte';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { fromAlt, toAlt, UNIT_LABELS } from '#lib/ui/units';

  const alt = $derived(unitPrefs.units.alt);
</script>

<div class="fields">
  <label for="as-key">{m.airspace_key()}</label>
  <input
    id="as-key"
    type="password"
    autocomplete="off"
    value={prefs.key}
    onchange={(e) => prefs.setKey(e.currentTarget.value.trim())}
  />
</div>
{#if !prefs.key}
  <p class="hint">
    <!-- Static i18n message with a fixed link, no user input. -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    {@html m.airspace_key_hint({
      link: '<a href="https://www.openaip.net" target="_blank" rel="noreferrer">openaip.net</a>'
    })}
  </p>
{/if}
<label class="switch">
  <input
    type="checkbox"
    {...{ switch: true }}
    disabled={!prefs.key}
    checked={prefs.show}
    onchange={(e) => prefs.set({ show: e.currentTarget.checked })}
  />
  {m.airspace_show()}
</label>
<fieldset class="feature" disabled={!prefs.key || !prefs.show}>
  <div class="fields">
    <span>{m.airspace_classes()}</span>
    <span class="classes">
      {#each AIRSPACE_CLASSES as c (c)}
        <label>
          <input
            type="checkbox"
            checked={prefs.classes.includes(c)}
            onchange={(e) =>
              prefs.set({
                classes: AIRSPACE_CLASSES.filter((x) => (x === c ? e.currentTarget.checked : prefs.classes.includes(x)))
              })}
          />
          {c === 'other' ? m.airspace_class_other() : c}
        </label>
      {/each}
    </span>
    <label for="as-floor">{m.airspace_floor()}</label>
    <span class="range">
      <input
        id="as-floor"
        type="range"
        min="0"
        max={Math.round(toAlt(MAX_FLOOR_LIMIT, alt))}
        step={alt === 'ft' ? 100 : 50}
        value={Math.round(toAlt(prefs.maxFloor, alt))}
        oninput={(e) => prefs.set({ maxFloor: fromAlt(e.currentTarget.valueAsNumber, alt) })}
      />
      <output for="as-floor">{Math.round(toAlt(prefs.maxFloor, alt))} {UNIT_LABELS.alt[alt]}</output>
    </span>
    <label for="as-opacity">{m.common_opacity()}</label>
    <input
      id="as-opacity"
      type="range"
      min="0.1"
      max="0.6"
      step="0.05"
      value={prefs.opacity}
      oninput={(e) => prefs.set({ opacity: e.currentTarget.valueAsNumber })}
    />
  </div>
  {#if qnhState.source}
    <p class="hint">
      {qnhState.source === 'flight'
        ? m.airspace_qnh_flight({ hpa: Math.round(qnhState.hpa) })
        : m.airspace_qnh_standard({ hpa: Math.round(qnhState.hpa) })}
    </p>
  {/if}
</fieldset>

<style>
  .switch {
    margin-top: var(--space-2);
  }
  .fields {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    justify-items: start;
    gap: 6px 10px;
  }
  .fields > :global(input) {
    max-width: 100%;
  }
  label,
  .fields > span:first-of-type {
    color: var(--muted);
  }
  .classes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) 10px;
  }
  .classes label {
    color: inherit;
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
    min-width: 56px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .hint {
    margin: var(--space-2) 0 0;
    max-width: 260px;
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
