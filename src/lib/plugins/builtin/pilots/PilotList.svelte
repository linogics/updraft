<script lang="ts">
  import { distance } from '@linogics/updraft-analysis/domain/geo';
  import Pencil from '@lucide/svelte/icons/pencil';

  import EditTrackDialog from '#lib/components/logbook/EditTrackDialog.svelte';
  import AddPilotDialog from '#lib/components/studio/AddPilotDialog.svelte';
  import { indexAt, positionAt } from '#lib/domain/timeline';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { useNeed } from '#lib/state/useNeed.svelte';
  import { formatClock, formatDate } from '#lib/ui/format';
  import { formatAlt, formatDistance, formatSpeed, formatVario } from '#lib/ui/units';

  let { studio }: { studio: StudioState } = $props();

  let picker: AddPilotDialog;
  let trackEditor: EditTrackDialog;

  // The AGL column needs ground heights.
  useNeed(() => studio, 'ground');

  // Live values, recomputed as time advances.
  const rows = $derived(
    studio.flights.map((f) => {
      const { fixes } = f.flight;
      const t = studio.time;
      const inFlight = t >= fixes[0].t && t <= fixes[fixes.length - 1].t;
      const i = indexAt(fixes, t);
      const p = positionAt(fixes, t);
      const u = unitPrefs.units;
      const agl = studio.aglAt(f, i);
      return {
        f,
        inFlight,
        alt: formatAlt(p.alt, u),
        agl: inFlight && agl !== undefined ? formatAlt(agl, u) : '–',
        vario: formatVario(inFlight ? f.analysis.vario[i] : 0, u),
        speed: formatSpeed(inFlight ? f.analysis.speed[i] : 0, u),
        varioUp: f.analysis.vario[i] > 0.2,
        dist: formatDistance(distance(fixes[0], p), u),
        // Recorded clock time, shown when the flight is shifted on the playback clock.
        local: f.timeOffset ? `${formatDate(f.source.date)} ${formatClock(studio.localTime(f))}` : null
      };
    })
  );
</script>

<section>
  <div class="head"><span class="live"><span>{m.pilots_alt()}</span><span>AGL</span></span></div>
  <ul>
    {#each rows as r (r.f.flight.id)}
      {@const selected = r.f.flight.id === studio.selected?.flight.id}
      <li class:selected class:landed={!r.inFlight}>
        <input
          type="checkbox"
          checked={r.f.visible}
          onchange={(e) => studio.setVisible(r.f.flight.id, e.currentTarget.checked)}
          aria-label={m.pilots_show({ pilot: r.f.flight.pilot })}
        />
        <span class="color">
          <input
            type="color"
            class="swatch"
            value={r.f.color}
            style:background={r.f.color}
            onchange={(e) => studio.setPilotColor(r.f.flight.id, e.currentTarget.value)}
            aria-label={m.pilots_colour_of({ pilot: r.f.flight.pilot })}
            title={m.pilots_change_colour()}
          />
          {#if studio.colorOverrides[r.f.flight.id]}
            <button
              class="reset"
              onclick={() => studio.setPilotColor(r.f.flight.id, null)}
              title={m.pilots_reset_colour()}
              aria-label={m.pilots_reset_colour_of({ pilot: r.f.flight.pilot })}
            >
              ✕
            </button>
          {/if}
        </span>
        <button class="name" onclick={() => (studio.selectedId = r.f.flight.id)}>
          <span>
            <span class="pilot" title={r.f.flight.pilot}>{r.f.flight.pilot}</span>
            <span class="glider" title={r.f.flight.glider ?? r.f.flight.sourceName}>
              {r.f.flight.glider ?? r.f.flight.sourceName}
            </span>
          </span>
        </button>
        <button
          type="button"
          class="edit"
          onclick={() => trackEditor.open(r.f.source.id)}
          title={m.edit_track_open()}
          aria-label={m.edit_track_open_aria({ pilot: r.f.flight.pilot, date: r.f.source.date })}
        >
          <Pencil size={16} aria-hidden="true" />
        </button>
        <span class="live">
          <span>{r.alt}</span>
          <span title={m.pilots_agl_title()}>{r.agl}</span>
          <span class:up={r.varioUp}>{r.vario}</span>
          <span>{r.speed}</span>
          <span class="muted">{r.dist}</span>
          {#if r.local}<span class="muted" title={m.pilots_recorded_time()}>{r.local}</span>{/if}
        </span>
      </li>
    {/each}
  </ul>
  <button type="button" class="add" onclick={() => picker.open()}>{m.pilots_add()}</button>
  <AddPilotDialog {studio} bind:this={picker} />
  <EditTrackDialog bind:this={trackEditor} />
</section>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: auto auto 1fr auto auto;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-1);
    border-radius: var(--radius);
  }
  li.selected {
    background: var(--surface-2);
  }
  li.landed {
    opacity: 0.8;
  }
  .name {
    all: unset;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    cursor: pointer;
    min-width: 0;
  }
  .name > span {
    min-width: 0;
    flex: 1;
  }
  .edit {
    all: unset;
    cursor: pointer;
    color: var(--muted);
    padding: 0 var(--space-1);
  }
  .color {
    position: relative;
    display: flex;
  }
  .swatch {
    appearance: none;
    flex: none;
    /* As tall as the pilot and glider lines, not the taller live column. */
    width: 4px;
    height: 32px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  /* Wider hit area for a finger, the colour bar keeps its 4px look. */
  @media (pointer: coarse) {
    .swatch {
      box-sizing: content-box;
      padding-inline: var(--space-3);
      background-clip: content-box;
    }
  }
  .swatch::-webkit-color-swatch-wrapper {
    padding: 0;
  }
  .swatch::-webkit-color-swatch,
  .swatch::-moz-color-swatch {
    border: 0;
    border-radius: var(--radius-sm);
  }
  .reset {
    all: unset;
    position: absolute;
    top: -7px;
    right: -8px;
    font-size: var(--text-xs);
    color: var(--muted);
    cursor: pointer;
  }
  .pilot {
    display: block;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .glider {
    display: block;
    font-size: var(--text-xs);
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .add {
    justify-content: center;
    margin-top: var(--space-2);
    width: 100%;
  }
  .head {
    display: flex;
    justify-content: flex-end;
    padding: 0 var(--space-1);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .live {
    display: grid;
    grid-template-columns: auto auto;
    column-gap: var(--space-2);
    justify-items: end;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .live > span:nth-child(n + 3) {
    grid-column: 1 / -1;
  }
  .up {
    font-weight: 700;
  }
  .muted {
    color: var(--muted);
  }
</style>
