<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';

  import { mapCredits } from '#lib/export/credits';
  import { pngFilename } from '#lib/export/filename';
  import { ALL_PARTS, type OverlayParts, paintOverlay, PART_LABELS } from '#lib/export/overlay';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { exportPlugins, paintPlugins } from '#lib/studio/exportHooks.svelte';
  import { thermalOverlayPrefs } from '#lib/thermals/prefs.svelte';

  let { studio }: { studio: StudioState } = $props();

  const PRESETS = [
    { label: '16:9', width: 1920, height: 1080 },
    { label: '9:16', width: 1080, height: 1920 },
    { label: '1:1', width: 1080, height: 1080 }
  ];
  const MIN = 320;
  const MAX = 4096;
  const clamp = (v: number | null) => Math.min(MAX, Math.max(MIN, Math.round(Number(v)) || MIN));

  let width = $state<number | null>(1920);
  let height = $state<number | null>(1080);
  const parts = $state<OverlayParts>({ ...ALL_PARTS });
  let busy = $state(false);
  let error = $state('');
  let pluginNotice = $state('');
  // Plugins the user switched off for this export.
  const off = new SvelteSet<string>();

  const w = $derived(clamp(width));
  const h = $derived(clamp(height));
  const credits = $derived(
    mapCredits(studio.basemap, studio.terrain, thermalOverlayPrefs.showThermals || thermalOverlayPrefs.showSkyways)
  );
  const plugins = $derived(exportPlugins());
  const canExport = $derived(!!studio.capture && !!studio.selected && !busy);

  function pick(p: { width: number; height: number }) {
    width = p.width;
    height = p.height;
  }

  async function download() {
    const sel = studio.selected;
    const capture = studio.capture;
    if (!sel || !capture) return;
    busy = true;
    error = '';
    pluginNotice = '';
    // The HUD shows AGL, so wait for the ground heights.
    const release = parts.hud ? studio.need('ground') : undefined;
    try {
      await studio.whenReady('ground');
      // The captured frame is already w x h, so the overlay is painted straight onto it.
      const out = await capture(w, h);
      const ctx = out.getContext('2d')!;
      paintOverlay(
        ctx,
        w,
        h,
        {
          selected: sel,
          flights: studio.flights.filter((f) => f.visible),
          studioTime: studio.time,
          units: unitPrefs.units,
          credits
        },
        parts
      );
      const failed = new Set<string>();
      paintPlugins(
        ctx,
        plugins.filter((p) => !off.has(p.id)),
        studio.time,
        failed,
        (p) => (pluginNotice = m.export_plugin_failed({ name: p.name }))
      );
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error(m.export_png_error());
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = pngFilename(sel.source.pilot, sel.source.date, w, h);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      release?.();
      busy = false;
    }
  }
</script>

<div class="export">
  <fieldset>
    <legend>{m.export_size()}</legend>
    <div class="presets" role="group" aria-label={m.export_aspect_preset()}>
      {#each PRESETS as p (p.label)}
        <button type="button" aria-pressed={w === p.width && h === p.height} onclick={() => pick(p)}>{p.label}</button>
      {/each}
    </div>
    <div class="size">
      <label for="export-width">{m.common_width()}</label>
      <input id="export-width" type="number" min={MIN} max={MAX} step="1" bind:value={width} />
      <label for="export-height">{m.common_height()}</label>
      <input id="export-height" type="number" min={MIN} max={MAX} step="1" bind:value={height} />
    </div>
    <p class="hint">{m.export_image_size_hint({ width: w, height: h, min: MIN, max: MAX })}</p>
  </fieldset>

  <fieldset>
    <legend>{m.export_overlays()}</legend>
    {#each PART_LABELS as { key, label } (key)}
      <div class="check">
        <input id="export-part-{key}" type="checkbox" bind:checked={parts[key]} />
        <label for="export-part-{key}">{label()}</label>
      </div>
    {/each}
    {#each plugins as p (p.id)}
      <div class="check">
        <input
          id="export-plugin-{p.id}"
          type="checkbox"
          checked={!off.has(p.id)}
          onchange={(e) => (e.currentTarget.checked ? off.delete(p.id) : off.add(p.id))}
        />
        <label for="export-plugin-{p.id}">{p.name}</label>
      </div>
    {/each}
    {#if !parts.credits}
      <p class="warn" role="note">{m.export_image_credits_warn()}</p>
    {/if}
  </fieldset>

  <button type="button" class="download" onclick={download} disabled={!canExport}>
    {busy ? m.export_rendering() : m.export_image_button()}
  </button>
  {#if !studio.capture}
    <p class="hint">{m.export_menu_hint_switch()}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if pluginNotice}<p class="warn" role="status">{pluginNotice}</p>{/if}
</div>

<style>
  .export {
    display: grid;
    gap: var(--space-3);
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  legend {
    padding: 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .presets {
    display: flex;
  }
  .presets button {
    flex: 1;
    justify-content: center;
    border-radius: 0;
  }
  .presets button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .presets button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  .size {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .size input {
    min-width: 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  label {
    color: var(--muted);
  }
  .hint,
  .warn {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .warn {
    color: var(--warn);
  }
  .error {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
  .download {
    display: flex;
    justify-content: center;
    width: 100%;
    min-height: var(--control-h);
    padding: 0 var(--space-3);
    font-size: var(--text-md);
  }
</style>
