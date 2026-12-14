<script lang="ts">
  import { analyzeFlight } from '@linogics/updraft-analysis/domain/analysis/analyze';
  import Crosshair from '@lucide/svelte/icons/crosshair';
  import { onMount } from 'svelte';

  import { loadFlights } from '#lib/data/loadFlights';
  import { validGlideInput } from '#lib/domain/glide';
  import { glideFromFlights } from '#lib/gliders/fromFlights';
  import { gliders as profiles } from '#lib/gliders/gliders.svelte';
  import { m } from '#lib/paraglide/messages';
  import type { FlightsService, FlightSummary } from '#lib/plugins/api';
  import { services } from '#lib/plugins/services';
  import { glide, type GlideInputs } from '#lib/state/glide.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { formatAlt, fromAlt, fromSpeed, toAlt, toSpeed, UNIT_LABELS } from '#lib/ui/units';

  const u = $derived(unitPrefs.units);
  const { inputs } = $derived(glide);

  let summaries = $state<readonly FlightSummary[]>([]);
  let gliders = $state<string[]>([]);
  let glider = $state('');
  let profile = $state<{ ld: number; speed: number; count: number } | null>(null);
  let run = 0;
  let windId = $state('');
  let windMissing = $state(false);
  const tracked = $derived(summaries.filter((f) => f.fixCount > 0).toSorted((a, b) => b.startTime - a.startTime));

  /** Fills the wind inputs from the average wind that the thermal circles of one logbook flight give. */
  async function useFlightWind() {
    const [flight] = await loadFlights([windId || tracked[0].id]).catch(() => []);
    const avg = flight ? analyzeFlight(flight).wind.average : null;
    windMissing = !avg;
    if (avg) glide.set({ windSpeed: avg.speed, windFrom: Math.round(avg.direction) % 360 });
  }

  /** The polar of a profile when it has one, else the median glide of the glider's logbook flights. */
  async function pick(name: string, apply: boolean) {
    glider = name;
    const id = ++run;
    const polar = profiles.byName(name)?.polar ?? null;
    if (apply) {
      if (polar) glide.set({ ld: polar.bestGlide, airspeed: polar.vBestGlide });
      glide.polar = polar;
    }

    const found = await glideFromFlights(summaries, name);
    if (id !== run) return;
    profile = found;
    if (apply && !polar) useLogbook();
  }

  function useLogbook() {
    if (!profile) return;
    glide.set({ ld: Math.round(profile.ld * 10) / 10, airspeed: profile.speed });
    glide.polar = null;
  }

  onMount(async () => {
    await profiles.load();
    try {
      summaries = await services.use<FlightsService>('updraft/flights@1').list();
    } catch {
      return;
    }

    const byNewest = summaries.filter((f) => f.glider).toSorted((a, b) => b.startTime - a.startTime);
    const names = [...profiles.list.map((g) => g.name), ...byNewest.map((f) => f.glider!)];
    gliders = [...new Map(names.map((n) => [n.toLowerCase(), n])).values()].toSorted((a, b) => a.localeCompare(b));
    if (byNewest.length) await pick(byNewest[0].glider!, !glide.stored);
  });

  const num = (e: Event) => +(e.currentTarget as HTMLInputElement).value;
  const set = (key: keyof GlideInputs, e: Event, from: (v: number) => number = (v) => v) => {
    if (!validGlideInput(key, num(e))) return;
    glide.set({ [key]: from(num(e)) });
    // Typed numbers replace the polar, so the legs use them as they are.
    if (key === 'ld' || key === 'airspeed') glide.polar = null;
  };
  const alt = (v: number) => Math.round(toAlt(v, u.alt));
  const speed = (v: number) => Math.round(toSpeed(v, u.speed) * 10) / 10;
</script>

<div class="grid">
  <button type="button" aria-pressed={glide.armed} onclick={() => (glide.armed = !glide.armed)}>
    <Crosshair size={14} aria-hidden="true" />
    {glide.armed ? m.glide_picking() : m.glide_pick_start()}
  </button>

  <label>
    {m.glide_start_alt({ unit: UNIT_LABELS.alt[u.alt] })}
    <input
      type="number"
      min="0"
      step="any"
      value={alt(inputs.altitude)}
      onchange={(e) => set('altitude', e, (v) => fromAlt(v, u.alt))}
    />
  </label>
  <p class="muted">
    {glide.ground === null ? m.glide_hint() : m.glide_agl({ agl: formatAlt(inputs.altitude - glide.ground, u) })}
  </p>

  {#if gliders.length}
    <label>
      {m.glide_glider()}
      <select value={glider} onchange={(e) => pick(e.currentTarget.value, true)}>
        {#each gliders as g (g)}<option value={g}>{g}</option>{/each}
      </select>
    </label>
    <p class="muted">
      {#if profile}
        {m.glide_samples({ count: profile.count, ld: Math.round(profile.ld * 10) / 10 })}
        <button type="button" onclick={useLogbook}>{m.glide_use_logbook()}</button>
      {:else}
        {m.glide_no_data()}
      {/if}
    </p>
  {/if}

  {#if tracked.length}
    <label>
      {m.glide_wind_flight()}
      <select
        value={windId || tracked[0].id}
        onchange={(e) => ((windId = e.currentTarget.value), (windMissing = false))}
      >
        {#each tracked as f (f.id)}<option value={f.id}>{f.date} {f.pilot}</option>{/each}
      </select>
    </label>
    <p class="muted">
      <button type="button" onclick={useFlightWind}>{m.glide_use_flight_wind()}</button>
      {#if windMissing}{m.glide_no_wind()}{/if}
    </p>
  {/if}

  <label>
    {m.glide_ld()}
    <input type="number" min="1" step="any" value={inputs.ld} onchange={(e) => set('ld', e)} />
  </label>
  <label>
    {m.glide_airspeed({ unit: UNIT_LABELS.speed[u.speed] })}
    <input
      type="number"
      min="1"
      step="any"
      value={speed(inputs.airspeed)}
      onchange={(e) => set('airspeed', e, (v) => fromSpeed(v, u.speed))}
    />
  </label>
  <label>
    {m.glide_wind_speed({ unit: UNIT_LABELS.speed[u.speed] })}
    <input
      type="number"
      min="0"
      step="any"
      value={speed(inputs.windSpeed)}
      onchange={(e) => set('windSpeed', e, (v) => fromSpeed(v, u.speed))}
    />
  </label>
  <label>
    {m.glide_wind_dir()}
    <input
      type="number"
      min="0"
      max="360"
      step="1"
      value={inputs.windFrom}
      onchange={(e) => set('windFrom', e, (v) => ((v % 360) + 360) % 360)}
    />
  </label>
  <label>
    {m.glide_margin({ unit: UNIT_LABELS.alt[u.alt] })}
    <input
      type="number"
      min="0"
      step="any"
      value={alt(inputs.margin)}
      onchange={(e) => set('margin', e, (v) => fromAlt(v, u.alt))}
    />
  </label>
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-3);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  input {
    width: 100%;
    box-sizing: border-box;
  }
  select {
    min-width: 120px;
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
</style>
