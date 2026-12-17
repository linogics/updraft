<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';

  import DiscoverMap from '#lib/components/discover/DiscoverMap.svelte';
  import BarChart from '#lib/components/logbook/BarChart.svelte';
  import {
    type BoxKind,
    EMPTY_FORM,
    type FormError,
    monthBars,
    type StatMetric,
    statTotals,
    toFilter
  } from '#lib/discover/filter';
  import { publicStudioHref } from '#lib/discover/scene';
  import { encodeRoute } from '#lib/domain/route';
  import { routeFromFlight } from '#lib/domain/routeFromFlight';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { BBox, MonthStat, PublicFlight, PublicScene, TrackFix } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDate, formatNumber } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  type Edges = Record<'south' | 'west' | 'north' | 'east', number | null>;

  const KINDS: BoxKind[] = ['crossed', 'takeoff', 'landing'];
  const KIND_LABEL: Record<BoxKind, () => string> = {
    crossed: () => m.discover_box_crossed(),
    takeoff: () => m.discover_box_takeoff(),
    landing: () => m.discover_box_landing()
  };
  const ERRORS: Record<FormError, () => string> = {
    box: () => m.discover_error_box(),
    crossed_size: () => m.discover_error_crossed_size(),
    years: () => m.discover_error_years(),
    km: () => m.discover_error_km()
  };
  const CLASSES = ['EN-A', 'EN-B', 'EN-C', 'EN-D', 'CCC', 'Hang glider'];
  const CONCURRENT_TRACKS = 4;

  let view = $state<'flights' | 'stats' | 'scenes'>('flights');
  const edges = $state<Record<BoxKind, Edges>>({
    crossed: { south: null, west: null, north: null, east: null },
    takeoff: { south: null, west: null, north: null, east: null },
    landing: { south: null, west: null, north: null, east: null }
  });
  let active = $state<BoxKind>('crossed');
  let drawing = $state<BoxKind | null>(null);
  let months = $state<number[]>([]);
  let yearFrom = $state<number | null>(null);
  let yearTo = $state<number | null>(null);
  let gliderClass = $state('');
  let minKm = $state<number | null>(null);
  let maxKm = $state<number | null>(null);

  let flights = $state.raw<PublicFlight[]>([]);
  let next = $state('');
  let tracks = $state.raw<Record<string, TrackFix[]>>({});
  let selected = $state<string | null>(null);
  let searched = $state(false);
  let busy = $state(false);
  let error = $state('');
  let stats = $state.raw<MonthStat[] | null>(null);
  let scenes = $state.raw<PublicScene[]>([]);
  let scenesNext = $state('');
  let scenesLoaded = $state(false);
  let reporting = $state<{ flight: string } | { scene: string } | null>(null);
  let reason = $state('');
  let notice = $state('');
  let map = $state<DiscoverMap>();
  // Counts searches, so tracks of an older result do not land in a newer one.
  let run = 0;

  const u = $derived(unitPrefs.units);
  const boxes = $derived(
    Object.fromEntries(
      KINDS.map((k) => {
        const e = edges[k];
        const all = e.south !== null && e.west !== null && e.north !== null && e.east !== null;
        return [k, all ? (e as BBox) : null];
      })
    ) as Record<BoxKind, BBox | null>
  );
  const monthNames = $derived(
    Array.from({ length: 12 }, (_, i) =>
      new Intl.DateTimeFormat(getLocale(), { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, i, 15))
    )
  );

  const form = $derived({ ...EMPTY_FORM, boxes, months, yearFrom, yearTo, gliderClass, minKm, maxKm });

  function setBox(kind: BoxKind, b: BBox) {
    const r = (v: number) => Math.round(v * 1000) / 1000;
    edges[kind] = { south: r(b.south), west: r(b.west), north: r(b.north), east: r(b.east) };
  }

  function clearBox(kind: BoxKind) {
    edges[kind] = { south: null, west: null, north: null, east: null };
  }

  function useView() {
    const b = map?.viewBox();
    if (b) setBox(active, b);
  }

  function toggleMonth(n: number) {
    months = months.includes(n) ? months.filter((x) => x !== n) : [...months, n];
  }

  /** Loads the tracks of a page for the map, a few at a time. A track that fails is left out. */
  async function loadTracks(page: PublicFlight[], mine: number) {
    const api = syncClient.discoverApi();
    const queue = page.filter((f) => f.hasTrack);
    await Promise.all(
      Array.from({ length: CONCURRENT_TRACKS }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          try {
            const fixes = await api?.getPublicFixes(f.id);
            if (fixes?.length && mine === run) tracks = { ...tracks, [f.id]: fixes };
          } catch {
            // The row stays, only its line is missing.
          }
        }
      })
    );
  }

  async function search(more = false) {
    const api = syncClient.discoverApi();
    if (!api) return;

    const parsed = toFilter(form);
    if ('error' in parsed) {
      error = ERRORS[parsed.error]();
      return;
    }

    const mine = more ? run : ++run;
    busy = true;
    error = '';
    try {
      const page = await api.searchFlights(parsed.filter, more ? next : '');
      flights = more ? [...flights, ...page.flights] : page.flights;
      next = page.next;
      searched = true;
      if (!more) {
        tracks = {};
        selected = null;
      }

      void loadTracks(page.flights, mine);
    } catch (e) {
      error = m.discover_error({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  }

  async function loadStats() {
    const api = syncClient.discoverApi();
    if (!api) return;

    const parsed = toFilter(form);
    if ('error' in parsed) {
      error = ERRORS[parsed.error]();
      return;
    }

    busy = true;
    error = '';
    try {
      const { takeoff, gliderClass, yearFrom, yearTo } = parsed.filter;
      stats = await api.getDiscoverStats({ takeoff, gliderClass, yearFrom, yearTo });
    } catch (e) {
      error = m.discover_error({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  }

  async function loadScenes(more = false) {
    const api = syncClient.discoverApi();
    if (!api) return;

    busy = true;
    error = '';
    try {
      const page = await api.listScenes(more ? scenesNext : '');
      scenes = more ? [...scenes, ...page.scenes] : page.scenes;
      scenesNext = page.next;
      scenesLoaded = true;
    } catch (e) {
      error = m.discover_error({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  }

  async function useAsRoute(f: PublicFlight) {
    error = '';
    try {
      const fixes = tracks[f.id] ?? (await syncClient.discoverApi()?.getPublicFixes(f.id)) ?? [];
      if (!fixes.length) throw new Error(m.discover_bad_track());

      const route = routeFromFlight(
        fixes.map((x) => ({ t: x.t, lat: x.lat, lon: x.lon, alt: x.alt })),
        3
      );
      await goto(`/plan?r=${encodeURIComponent(encodeRoute(route))}`);
    } catch (e) {
      error = m.discover_error({ error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function sendReport(e: SubmitEvent) {
    e.preventDefault();
    if (!reporting) return;

    error = '';
    notice = '';
    try {
      await syncClient.discoverApi()?.report(reporting, reason.trim());
      notice = m.discover_reported();
      reporting = null;
      reason = '';
    } catch (err) {
      error = m.discover_error({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  const pilot = (f: PublicFlight) => (typeof f.summary?.pilot === 'string' ? f.summary.pilot : '');
  const site = (f: PublicFlight) => (typeof f.summary?.site === 'string' ? f.summary.site : '');
  const day = (t: number) => formatDate(new Date(t).toISOString().slice(0, 10));

  const CHARTS: { metric: StatMetric; label: () => string; format: (v: number) => string }[] = [
    { metric: 'flights', label: () => m.discover_stat_flights(), format: (v) => formatNumber(v) },
    { metric: 'totalKm', label: () => m.discover_stat_total(), format: (v) => formatDistance(v * 1000, u) },
    { metric: 'over50', label: () => m.discover_stat_over({ km: 50 }), format: (v) => formatNumber(v) },
    { metric: 'over100', label: () => m.discover_stat_over({ km: 100 }), format: (v) => formatNumber(v) },
    { metric: 'over200', label: () => m.discover_stat_over({ km: 200 }), format: (v) => formatNumber(v) }
  ];
  // Stats only filter by the takeoff box.
  const kinds = $derived<BoxKind[]>(view === 'flights' ? KINDS : ['takeoff']);
  const totals = $derived(stats ? statTotals(stats) : null);

  onMount(() => void syncClient.init());

  $effect(() => {
    if (view === 'scenes' && !scenesLoaded && syncClient.hasDiscover) void loadScenes();
  });
  // Scrolls the list to the row picked on the map.
  $effect(() => {
    if (selected) document.getElementById(`flight-${selected}`)?.scrollIntoView({ block: 'nearest' });
  });
</script>

<svelte:head>
  <title>{m.discover_title()}</title>
</svelte:head>

<div class="discover">
  <header>
    <h1 class="sr">{m.discover_title()}</h1>
    {#if syncClient.hasDiscover}
      <div class="seg" role="group" aria-label={m.discover_views()}>
        {#each ['flights', 'stats', 'scenes'] as const as k (k)}
          <button aria-pressed={view === k} onclick={() => (view = k)}>
            {{ flights: m.discover_tab_flights, stats: m.discover_tab_stats, scenes: m.discover_tab_scenes }[k]()}
          </button>
        {/each}
      </div>
    {/if}
  </header>

  <div role="alert">{error}</div>
  <p class="notice" role="status">{notice}</p>

  {#if !syncClient.ready}
    <p class="muted" role="status">{m.club_loading()}</p>
  {:else if !syncClient.hasDiscover}
    <p class="muted">{m.discover_unavailable()}</p>
    <p class="muted"><a href="/">{m.club_about_link()}</a></p>
  {:else}
    {#if view !== 'scenes'}
      <form
        class="form"
        onsubmit={(e) => {
          e.preventDefault();
          void (view === 'flights' ? search() : loadStats());
        }}
      >
        <fieldset class="boxes">
          <legend>{m.discover_area()}</legend>
          <div class="seg" role="group" aria-label={m.discover_box_pick()}>
            {#each kinds as k (k)}
              <button type="button" aria-pressed={active === k} onclick={() => (active = k)}>
                {KIND_LABEL[k]()}{boxes[k] ? ' ✓' : ''}
              </button>
            {/each}
          </div>
          <div class="edges">
            {#each [['north', m.discover_north()], ['south', m.discover_south()], ['west', m.discover_west()], ['east', m.discover_east()]] as const as [edge, label] (edge)}
              <label>
                {label}
                <input type="number" step="0.001" bind:value={edges[active][edge]} />
              </label>
            {/each}
          </div>
          <div class="actions">
            {#if view === 'flights'}
              <button
                type="button"
                aria-pressed={drawing === active}
                onclick={() => (drawing = drawing ? null : active)}
              >
                {m.discover_draw()}
              </button>
              <button type="button" onclick={useView}>{m.discover_use_view()}</button>
            {/if}
            <button type="button" onclick={() => clearBox(active)} disabled={!boxes[active]}>
              {m.discover_clear()}
            </button>
          </div>
        </fieldset>

        <div class="fields">
          <label>
            {m.discover_glider_class()}
            <input list="glider-classes" bind:value={gliderClass} autocomplete="off" />
            <datalist id="glider-classes">
              {#each CLASSES as c (c)}<option value={c}></option>{/each}
            </datalist>
          </label>
          <label>{m.discover_year_from()} <input type="number" min="1980" max="2100" bind:value={yearFrom} /></label>
          <label>{m.discover_year_to()} <input type="number" min="1980" max="2100" bind:value={yearTo} /></label>
          {#if view === 'flights'}
            <label>{m.discover_min_km()} <input type="number" min="0" step="any" bind:value={minKm} /></label>
            <label>{m.discover_max_km()} <input type="number" min="0" step="any" bind:value={maxKm} /></label>
          {/if}
        </div>

        {#if view === 'flights'}
          <fieldset class="months">
            <legend>{m.discover_months()}</legend>
            {#each monthNames as name, i (i)}
              <button type="button" aria-pressed={months.includes(i + 1)} onclick={() => toggleMonth(i + 1)}>
                {name}
              </button>
            {/each}
          </fieldset>
        {/if}

        <button type="submit" disabled={busy}>
          {view === 'flights' ? m.discover_search() : m.discover_show_stats()}
        </button>
      </form>
    {/if}

    {#if view === 'flights'}
      <DiscoverMap
        bind:this={map}
        {flights}
        {tracks}
        {selected}
        {boxes}
        {drawing}
        onselect={(id) => (selected = id)}
        ondrawn={(kind, b) => {
          setBox(kind, b);
          drawing = null;
        }}
      />

      {#if searched && !flights.length}
        <p class="muted">{m.discover_empty()}</p>
      {:else if flights.length}
        <p class="muted" role="status">{m.discover_found({ count: flights.length })}{next ? '+' : ''}</p>
        <ul class="results">
          {#each flights as f (f.id)}
            <li id="flight-{f.id}" class:selected={selected === f.id}>
              <button type="button" class="row" onclick={() => (selected = f.id)} aria-pressed={selected === f.id}>
                <span class="when">{day(f.takeoffTime)}</span>
                <span class="who">{pilot(f) || m.sync_pilot_fallback()}</span>
                <span class="where">{site(f)}</span>
                <span class="km">{formatDistance(f.distanceKm * 1000, u)}</span>
                <span class="class">{f.gliderClass}</span>
              </button>
              <span class="row-actions">
                {#if f.hasTrack}
                  <a href={publicStudioHref({ flights: [f.id] }, null)}>{m.discover_open()}</a>
                  <button type="button" onclick={() => void useAsRoute(f)}>{m.discover_use_route()}</button>
                {/if}
                <button
                  type="button"
                  disabled={!syncClient.session}
                  title={syncClient.session ? undefined : m.discover_report_signin()}
                  onclick={() => (reporting = { flight: f.id })}
                >
                  {m.discover_report()}
                </button>
              </span>
            </li>
          {/each}
        </ul>
        {#if next}
          <button type="button" onclick={() => void search(true)} disabled={busy}>{m.discover_more()}</button>
        {/if}
      {/if}
    {:else if view === 'stats'}
      {#if stats && totals}
        {#if !stats.length}
          <p class="muted">{m.discover_empty()}</p>
        {:else}
          <dl class="readouts">
            <div>
              <dt>{m.discover_stat_flights()}</dt>
              <dd>{formatNumber(totals.flights)}</dd>
            </div>
            <div>
              <dt>{m.discover_stat_total()}</dt>
              <dd>{formatDistance(totals.totalKm * 1000, u)}</dd>
            </div>
            <div>
              <dt>{m.discover_stat_longest()}</dt>
              <dd>{formatDistance(totals.maxKm * 1000, u)}</dd>
            </div>
          </dl>
          <div class="charts">
            {#each CHARTS as c (c.metric)}
              <BarChart bars={monthBars(stats, c.metric)} label={c.label()} format={c.format} />
            {/each}
          </div>
        {/if}
      {:else}
        <p class="muted">{m.discover_stats_hint()}</p>
      {/if}
    {:else}
      {#if scenesLoaded && !scenes.length}
        <p class="muted">{m.discover_no_scenes()}</p>
      {/if}
      <ul class="results">
        {#each scenes as s (s.id)}
          <li>
            <a class="row" href="/scene/{encodeURIComponent(s.id)}">
              <span class="when">{formatDate(new Date(s.createdAt).toISOString().slice(0, 10))}</span>
              <span class="who">{s.title || s.id}</span>
              <span class="where">{m.discover_scene_flights({ count: s.flightIds.length })}</span>
            </a>
            <span class="row-actions">
              <button
                type="button"
                disabled={!syncClient.session}
                title={syncClient.session ? undefined : m.discover_report_signin()}
                onclick={() => (reporting = { scene: s.id })}
              >
                {m.discover_report()}
              </button>
            </span>
          </li>
        {/each}
      </ul>
      {#if scenesNext}
        <button type="button" onclick={() => void loadScenes(true)} disabled={busy}>{m.discover_more()}</button>
      {/if}
    {/if}

    {#if reporting}
      <form class="form report" onsubmit={sendReport} aria-label={m.discover_report()}>
        <label class="wide">
          {m.discover_report_reason()}
          <textarea rows="2" maxlength="500" required bind:value={reason}></textarea>
        </label>
        <div class="actions">
          <button type="submit">{m.discover_report_send()}</button>
          <button type="button" onclick={() => (reporting = null)}>{m.common_cancel()}</button>
        </div>
      </form>
    {/if}
  {/if}
</div>

<style>
  .discover {
    display: grid;
    gap: var(--space-4);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .seg {
    display: flex;
    flex-wrap: wrap;
  }
  .seg button {
    border-radius: 0;
  }
  .seg button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .seg button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty,
  .notice:empty {
    display: none;
  }
  .muted,
  .notice {
    margin: 0;
    color: var(--muted);
  }
  .form {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--space-2);
    color: var(--muted);
  }
  .edges,
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr));
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .actions,
  .months {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .months legend {
    width: 100%;
  }
  .results {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .results li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .results li.selected {
    border-color: var(--accent, currentColor);
  }
  .row {
    display: grid;
    flex: 1;
    grid-template-columns: 7rem minmax(0, 1fr) minmax(0, 1fr) 6rem 5rem;
    gap: var(--space-2);
    min-width: 0;
    text-align: left;
    background: none;
    border: 0;
    color: inherit;
    text-decoration: none;
  }
  .row > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .readouts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-5);
    margin: 0;
  }
  .readouts dt {
    color: var(--muted);
  }
  .readouts dd {
    margin: 0;
    font: 600 20px/1.2 var(--display);
  }
  .charts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    gap: var(--space-3);
  }
  @media (max-width: 800px) {
    .row {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
