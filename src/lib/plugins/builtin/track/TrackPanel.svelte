<script lang="ts">
  import { COLOR_MODES, TRACK_STYLES, TRACK_WIDTH } from '#lib/domain/scene';
  import { m } from '#lib/paraglide/messages';
  import { colorPrefs } from '#lib/state/colorPrefs.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { colorModeLabel, scaleUnit } from '#lib/ui/legend';
  import { isValueMode } from '#lib/ui/trackScale';

  let { studio }: { studio: StudioState } = $props();

  const valueMode = $derived(isValueMode(studio.colorBy) ? studio.colorBy : null);
  const choice = $derived(valueMode ? colorPrefs.value.scales[valueMode] : null);
  const unit = $derived(valueMode ? scaleUnit(valueMode, unitPrefs.units) : null);
  const shown = (v: number) => Math.round(unit!.to(v) * 100) / 100;

  function setChoice(patch: Partial<NonNullable<typeof choice>>) {
    const scales = { ...colorPrefs.value.scales };
    scales[valueMode!] = { ...choice!, ...patch };
    colorPrefs.set({ scales });
  }

  // Switching to a typed range starts from the range on screen.
  function setAuto(auto: boolean) {
    const r = studio.colorRange;
    setChoice(auto || !r ? { auto } : { auto, min: r.min, max: r.max });
  }

  function typed(key: 'min' | 'max', value: string) {
    const v = Number(value);
    if (value.trim() !== '' && Number.isFinite(v)) setChoice({ [key]: unit!.from(v) });
  }

  const STYLE_LABELS = {
    solid: () => m.track_style_solid(),
    outline: () => m.track_style_outline(),
    dashed: () => m.track_style_dashed(),
    curtain: () => m.track_style_curtain(),
    glow: () => m.track_style_glow()
  } as const;
</script>

<div class="fields">
  <label for="track-color">{m.track_colour()}</label>
  <select id="track-color" bind:value={studio.colorBy}>
    {#each COLOR_MODES as mode (mode)}<option value={mode}>{colorModeLabel(mode)}</option>{/each}
  </select>

  {#if choice && unit}
    <span></span>
    <label class="check">
      <input type="checkbox" checked={choice.auto} onchange={(e) => setAuto(e.currentTarget.checked)} />
      {m.track_scale_auto()}
    </label>
    {#if !choice.auto}
      <label for="track-scale-min">{m.track_scale_min()}</label>
      <span class="width">
        <input
          id="track-scale-min"
          type="number"
          step="any"
          value={shown(choice.min)}
          onchange={(e) => typed('min', e.currentTarget.value)}
        />
        {unit.label}
      </span>
      <label for="track-scale-max">{m.track_scale_max()}</label>
      <span class="width">
        <input
          id="track-scale-max"
          type="number"
          step="any"
          value={shown(choice.max)}
          onchange={(e) => typed('max', e.currentTarget.value)}
        />
        {unit.label}
      </span>
    {/if}
  {/if}

  <label for="track-style">{m.track_style()}</label>
  <select id="track-style" bind:value={studio.trackStyle}>
    {#each TRACK_STYLES as s (s)}<option value={s}>{STYLE_LABELS[s]()}</option>{/each}
  </select>

  <label for="track-width">{m.track_width()}</label>
  <span class="width">
    <input
      id="track-width"
      type="range"
      min={TRACK_WIDTH.min}
      max={TRACK_WIDTH.max}
      step="1"
      bind:value={studio.trackWidth}
    />
    <output for="track-width">{studio.trackWidth} px</output>
  </span>

  <span></span>
  <label class="check"><input type="checkbox" bind:checked={studio.smoothTrack} /> {m.track_smooth()}</label>
</div>
{#if valueMode === 'glide' || valueMode === 'agl'}
  <p class="hint">{m.track_hint_grey()}</p>
{/if}
{#if studio.trackStyle === 'glow' && studio.colorBy !== 'pilot'}
  <p class="hint">{m.track_hint_glow()}</p>
{:else if studio.trackStyle === 'curtain'}
  <p class="hint">{m.track_hint_curtain()}</p>
{/if}
<p class="hint">{m.track_hint_dot()}</p>

<style>
  .fields {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  label {
    color: var(--muted);
  }
  select {
    width: 100%;
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: inherit;
  }
  .width {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .width input {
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
