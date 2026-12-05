<script lang="ts">
  import Trash2 from '@lucide/svelte/icons/trash-2';

  import { airspaceChecks } from '#lib/airspace/airspaceChecks.svelte';
  import { AIRSPACE_CLASSES, airspaceLabel, featureColor } from '#lib/airspace/model';
  import { openAirFiles } from '#lib/airspace/openairFiles.svelte';
  import { MAX_FLOOR_LIMIT } from '#lib/airspace/prefs';
  import { airspacePrefs as prefs } from '#lib/airspace/prefs.svelte';
  import { qnhState } from '#lib/airspace/qnh.svelte';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { formatClock } from '#lib/ui/format';
  import { formatAlt, fromAlt, toAlt, UNIT_LABELS } from '#lib/ui/units';

  const alt = $derived(unitPrefs.units.alt);
  let dragging = $state(false);
  const studio = $derived(airspaceChecks.studio);

  function addFiles(list: FileList | null) {
    for (const f of list ?? []) void openAirFiles.add(f);
  }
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

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="own"
  class:dragging
  ondragover={(e) => {
    e.preventDefault();
    dragging = true;
  }}
  ondragleave={() => (dragging = false)}
  ondrop={(e) => {
    e.preventDefault();
    dragging = false;
    addFiles(e.dataTransfer?.files ?? null);
  }}
>
  <h4>{m.airspace_own_title()}</h4>
  <input
    type="file"
    accept=".txt,.air,text/plain"
    multiple
    aria-label={m.airspace_own_add()}
    onchange={(e) => {
      addFiles(e.currentTarget.files);
      e.currentTarget.value = '';
    }}
  />
  <p class="hint">{dragging ? m.airspace_own_drop() : m.airspace_own_hint()}</p>
  {#if openAirFiles.files.length}
    <ul>
      {#each openAirFiles.files as f (f.id)}
        <li>
          <input
            type="checkbox"
            checked={f.visible}
            aria-label={m.airspace_own_visible({ name: f.name })}
            onchange={(e) => void openAirFiles.setVisible(f.id, e.currentTarget.checked)}
          />
          <input
            type="color"
            value={f.color}
            aria-label={m.airspace_own_color({ name: f.name })}
            onchange={(e) => void openAirFiles.setColor(f.id, e.currentTarget.value)}
          />
          <span class="name" title={f.name}>{f.name}</span>
          <span class="count">{m.airspace_own_count({ count: f.features.length })}</span>
          <button
            type="button"
            aria-label={m.airspace_own_delete({ name: f.name })}
            onclick={() => void openAirFiles.remove(f.id)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
          {#if f.errors.length}
            <p class="warn">
              {m.airspace_own_warnings({
                count: f.errors.length,
                line: f.errors[0].line,
                message: f.errors[0].message
              })}
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

{#if studio}
  <div class="violations">
    <h4>{m.airspace_violations_title()}</h4>
    {#if !studio.selected}
      <p class="hint">{m.airspace_violations_no_flight()}</p>
    {:else if !airspaceChecks.violations.length}
      <p class="hint">{m.airspace_violations_none()}</p>
    {:else}
      <ul>
        {#each airspaceChecks.violations as v, i (i)}
          {@const fix = studio.selected.flight.fixes[v.start]}
          <li>
            <button type="button" onclick={() => studio.seek(fix.t)}>
              <span class="dot" style:background={featureColor(v.feature.properties)}></span>
              <span>
                {formatClock(fix.t)}
                {formatAlt(fix.alt, unitPrefs.units)}
                {airspaceLabel(v.feature.properties, unitPrefs.units)}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    <p class="hint">{m.airspace_violations_hint()}</p>
  </div>
{/if}

<style>
  .violations {
    margin-top: var(--space-3);
    padding: var(--space-2);
  }
  .violations h4 {
    margin: 0 0 var(--space-1);
  }
  .violations ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-1);
  }
  .violations button {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    width: 100%;
    text-align: left;
    font-size: var(--text-sm);
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }
  .own {
    margin-top: var(--space-3);
    padding: var(--space-2);
    border: 1px dashed transparent;
    border-radius: var(--radius);
  }
  .own.dragging {
    border-color: var(--primary);
  }
  .own h4 {
    margin: 0 0 var(--space-1);
  }
  .own ul {
    margin: var(--space-2) 0 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-1);
  }
  .own li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .warn {
    flex-basis: 100%;
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .switch {
    margin-top: var(--space-2);
  }
  .fields {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    justify-items: start;
    gap: var(--space-2) var(--space-3);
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
    gap: var(--space-1) var(--space-3);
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
