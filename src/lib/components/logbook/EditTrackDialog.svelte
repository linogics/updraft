<script lang="ts">
  import type { Fix, Flight } from '@linogics/updraft-analysis/domain/model';
  import { detectTakeoffLanding } from '@linogics/updraft-analysis/domain/takeoffLanding';

  import { localDate } from '#lib/domain/formats/common';
  import { cutTrack, mergeTracks, removeSpikes } from '#lib/domain/trackEdit';
  import { m } from '#lib/paraglide/messages';
  import type { FlightSummary } from '#lib/plugins/api';
  import { flightRepository } from '#lib/storage';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatClock, formatDate } from '#lib/ui/format';

  /** Called after the new flights are saved. */
  let { onsaved }: { onsaved?: () => void } = $props();

  const W = 600;
  const H = 140;
  const GAP_WARN_MS = 3_600_000;

  let dialog: HTMLDialogElement;
  let flight = $state.raw<Flight | null>(null);
  let spikesOn = $state(false);
  let start = $state(0);
  let end = $state(0);
  let splits = $state<number[]>([]);
  let cursor = $state(0);
  let error = $state('');
  let busy = $state(false);
  let summaries = $state.raw<FlightSummary[]>([]);
  let added = $state.raw<{ summary: FlightSummary; fixes: Fix[] }[]>([]);
  let pick = $state('');

  const merged = $derived(mergeTracks([flight?.fixes ?? [], ...added.map((a) => a.fixes)]));
  // Without merged flights the stored track stays as it is.
  const base = $derived(added.length ? merged.fixes : (flight?.fixes ?? []));
  const cleaned = $derived(removeSpikes(base));
  const fixes = $derived(spikesOn ? cleaned.fixes : base);
  const choices = $derived(
    summaries
      .filter((s) => s.hasTrack && s.id !== flight?.id && !added.some((a) => a.summary.id === s.id))
      .sort(
        (a, b) =>
          Number(b.date === flight?.date) - Number(a.date === flight?.date) ||
          b.date.localeCompare(a.date) ||
          b.startTime - a.startTime
      )
  );
  const warnings = $derived.by(() => {
    const w: string[] = [];
    if (added.some((a) => a.summary.pilot !== flight?.pilot)) w.push(m.edit_track_warn_pilot());
    if (added.some((a) => a.summary.date !== flight?.date)) w.push(m.edit_track_warn_date());
    if (added.length && merged.overlap) w.push(m.edit_track_warn_overlap());
    if (merged.maxGapMs > GAP_WARN_MS) w.push(m.edit_track_warn_gap());
    return w;
  });
  const last = $derived(Math.max(fixes.length - 1, 1));
  const parts = $derived(fixes.length > 1 ? cutTrack(fixes, start, end, splits) : []);
  const shortPart = $derived(parts.some((p) => p.length < 2));
  const pct = (i: number) => `${(i / last) * 100}%`;
  const clock = (i: number) => (fixes[i] ? formatClock(fixes[i].t) : '');

  const line = $derived.by(() => {
    if (!fixes.length) return '';
    const alts = fixes.map((f) => f.alt);
    const lo = Math.min(...alts);
    const span = Math.max(...alts) - lo || 1;
    return fixes.map((f, i) => `${(i / last) * W},${H - 4 - ((f.alt - lo) / span) * (H - 8)}`).join(' ');
  });

  function reset() {
    ({ start, end } = detectTakeoffLanding(fixes));
    splits = [];
    cursor = start;
  }

  /** Opens the dialog for a stored flight. */
  export async function open(id: string) {
    error = '';
    spikesOn = false;
    flight = null;
    added = [];
    pick = '';
    dialog.showModal();

    try {
      flight = (await flightRepository.get(id)) ?? null;
      summaries = await flightRepository.list();
    } catch (err) {
      console.error('Could not load flight', err);
    }

    if (flight) reset();
    else error = m.edit_track_load_failed();
  }

  async function addMerge() {
    const summary = choices.find((s) => s.id === pick);
    if (!summary) return;
    error = '';

    try {
      const other = await flightRepository.get(summary.id);
      if (!other?.fixes.length) throw new Error('No track');
      added = [...added, { summary, fixes: other.fixes }];
      pick = '';
      reset();
    } catch (err) {
      console.error('Could not load flight to merge', err);
      error = m.edit_track_load_failed();
    }
  }

  function removeMerge(id: string) {
    added = added.filter((a) => a.summary.id !== id);
    reset();
  }

  function toggleSpikes(on: boolean) {
    spikesOn = on;
    reset();
  }

  const indexAt = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).closest('.chart')!.getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * last);
  };

  function drag(e: PointerEvent, set: (i: number) => void) {
    if (e.buttons !== 1) return;
    set(indexAt(e));
  }

  const setStart = (i: number) => (start = Math.max(0, Math.min(i, end - 1)));
  const setEnd = (i: number) => (end = Math.min(last, Math.max(i, start + 1)));

  function addSplit(i: number) {
    if (i > start && i < end && !splits.includes(i)) splits = [...splits, i].sort((a, b) => a - b);
  }

  function key(e: KeyboardEvent, i: number, set: (i: number) => void) {
    const step = e.shiftKey ? 10 : 1;
    const to = {
      ArrowLeft: i - step,
      ArrowDown: i - step,
      ArrowRight: i + step,
      ArrowUp: i + step,
      Home: 0,
      End: last
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    set(to);
  }

  const setCursor = (i: number) => (cursor = Math.max(0, Math.min(i, last)));

  function chartKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSplit(cursor);
    } else key(e, cursor, setCursor);
  }

  async function save() {
    if (!flight || shortPart) return;
    busy = true;
    error = '';

    try {
      const { fixes: _drop, id: _id, clubs: _clubs, ...meta } = flight;
      for (const part of parts) {
        await flightRepository.save({ ...meta, id: crypto.randomUUID(), date: localDate(part[0].t), fixes: part });
      }

      dialog.close();
      onsaved?.();
    } catch (err) {
      console.error('Could not save edited track', err);
      error = m.edit_track_save_failed();
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="edit-track-title" closedby="any">
  <h1 id="edit-track-title">{m.edit_track_title()}</h1>

  {#if flight}
    <p class="meta">{flight.pilot} · {formatDate(flight.date)}</p>

    <div class="chart">
      <!-- The pointer click is a mouse shortcut. Keyboard users add a split with Enter on the focused chart. -->
      <div
        class="plot"
        role="slider"
        tabindex="0"
        aria-label={m.edit_track_cursor()}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={cursor}
        aria-valuetext={clock(cursor)}
        onkeydown={chartKey}
        onpointermove={(e) => (cursor = indexAt(e))}
        onclick={(e) => addSplit(indexAt(e as unknown as PointerEvent))}
      >
        <svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
          />
          <rect class="dim" x="0" y="0" width={(start / last) * W} height={H} />
          <rect class="dim" x={(end / last) * W} y="0" width={W - (end / last) * W} height={H} />
        </svg>
        <span class="cursor" style:left={pct(cursor)}></span>
        {#each splits as s (s)}
          <span class="split" style:left={pct(s)}></span>
        {/each}
      </div>

      {#each [{ id: 'start', label: m.edit_track_start(), at: start, set: setStart }, { id: 'end', label: m.edit_track_end(), at: end, set: setEnd }] as h (h.id)}
        <span
          class="handle"
          role="slider"
          tabindex="0"
          aria-label={h.label}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={h.at}
          aria-valuetext={clock(h.at)}
          style:left={pct(h.at)}
          onpointerdown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onpointermove={(e) => drag(e, h.set)}
          onkeydown={(e) => key(e, h.at, h.set)}
        ></span>
      {/each}
    </div>

    <p class="times">{clock(start)} – {clock(end)}</p>

    <div class="row">
      <button type="button" onclick={() => addSplit(cursor)}>{m.edit_track_split_add()}</button>
      <button type="button" aria-pressed={spikesOn} onclick={() => toggleSpikes(!spikesOn)}>
        {m.edit_track_spikes()}
      </button>
      {#if spikesOn}<span role="status">{m.edit_track_spikes_removed({ count: cleaned.removed })}</span>{/if}
    </div>

    {#if splits.length}
      <ul class="splits" aria-label={m.edit_track_splits()}>
        {#each splits as s (s)}
          <li>
            {clock(s)}
            <button
              type="button"
              aria-label={m.edit_track_split_remove({ time: clock(s) })}
              onclick={() => (splits = splits.filter((x) => x !== s))}
            >
              ✕
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="row">
      <select bind:value={pick} aria-label={m.edit_track_merge()}>
        <option value="">{m.edit_track_merge()}</option>
        {#each choices as s (s.id)}
          <option value={s.id}>{formatDate(s.date)} · {s.pilot}</option>
        {/each}
      </select>
      <button type="button" disabled={!pick} onclick={addMerge}>{m.edit_track_merge_add()}</button>
    </div>

    {#if added.length}
      <ul class="splits" aria-label={m.edit_track_merge_added()}>
        {#each added as a (a.summary.id)}
          <li>
            {formatDate(a.summary.date)} · {a.summary.pilot}
            <button
              type="button"
              aria-label={m.edit_track_merge_remove({ name: `${a.summary.date} ${a.summary.pilot}` })}
              onclick={() => removeMerge(a.summary.id)}
            >
              ✕
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    {#each warnings as w (w)}<p class="warn" role="status">{w}</p>{/each}

    <p class="note">{m.edit_track_unsigned()}</p>
    {#if shortPart}<p class="error" role="alert">{m.edit_track_too_short()}</p>{/if}
  {/if}

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  <div class="row end">
    <button type="button" onclick={() => dialog.close()}>{m.common_cancel()}</button>
    <button
      type="button"
      class="primary"
      disabled={!flight || shortPart || busy || syncClient.readOnly}
      title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      onclick={save}
    >
      {m.edit_track_save({ count: parts.length })}
    </button>
  </div>
</dialog>

<style>
  dialog {
    width: min(640px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    margin: auto;
    padding: var(--space-4);
    font-size: var(--text-md);
  }
  dialog:modal {
    overscroll-behavior: contain;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h1 {
    margin: 0;
    font-size: var(--text-lg);
  }
  p {
    margin: 0;
  }
  .meta,
  .times,
  .note {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .chart {
    position: relative;
    margin: 0 var(--space-3);
  }
  .plot {
    position: relative;
    height: 140px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    cursor: crosshair;
    touch-action: pan-y;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .dim {
    fill: var(--surface-2);
    opacity: 0.75;
  }
  .cursor,
  .split {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 0;
    pointer-events: none;
  }
  .cursor {
    border-left: 1px dashed var(--muted);
  }
  .split {
    border-left: 2px solid var(--danger);
  }
  .handle {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 20px;
    margin-left: -10px;
    cursor: ew-resize;
    touch-action: none;
  }
  .handle::after {
    content: '';
    position: absolute;
    inset: 0 8px;
    border-radius: var(--radius-sm);
    background: var(--accent, currentColor);
  }
  .handle:focus-visible {
    outline: 2px solid var(--accent, currentColor);
    outline-offset: 2px;
  }
  .row {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    flex-wrap: wrap;
  }
  .end {
    justify-content: flex-end;
  }
  .splits {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    gap: var(--space-2);
    flex-wrap: wrap;
    font-size: var(--text-sm);
  }
  .warn {
    font-weight: 600;
    font-size: var(--text-sm);
  }
  .error {
    color: var(--danger);
    font-size: var(--text-sm);
  }
</style>
