<script lang="ts">
  import type { XcScore } from '@linogics/updraft-analysis/xc/types';
  import Funnel from '@lucide/svelte/icons/funnel';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { goto, replaceState } from '$app/navigation';

  import { countsForBadges } from '#lib/badges/local';
  import { setVisibility, shareFlight, visibilityOf } from '#lib/club/share';
  import Dropzone from '#lib/components/Dropzone.svelte';
  import Achievements from '#lib/components/logbook/Achievements.svelte';
  import Backup from '#lib/components/logbook/Backup.svelte';
  import BarChart from '#lib/components/logbook/BarChart.svelte';
  import Coach from '#lib/components/logbook/Coach.svelte';
  import EditTrackDialog from '#lib/components/logbook/EditTrackDialog.svelte';
  import GlidersPanel from '#lib/components/logbook/GlidersPanel.svelte';
  import Sync from '#lib/components/logbook/Sync.svelte';
  import TagInput from '#lib/components/logbook/TagInput.svelte';
  import Menu from '#lib/components/Menu.svelte';
  import PanelColumn from '#lib/components/panels/PanelColumn.svelte';
  import { panelStatus } from '#lib/components/studio/panelActions.svelte';
  import UrlOpen from '#lib/components/UrlOpen.svelte';
  import { buildDemoFlights, isDemoFlight } from '#lib/demo/demoFlights';
  import { localDate } from '#lib/domain/formats/common';
  import {
    badgesEmptyReason,
    breakdown,
    cleanTags,
    filterFlights,
    filterFromQuery,
    filterToQuery,
    hasExtraFilter,
    type LogFilter,
    monthly,
    NO_FILTER,
    totals,
    totalXcPoints,
    yearly
  } from '#lib/domain/logbook';
  import { checkNotice } from '#lib/gliders/glider';
  import { gliders as profiles } from '#lib/gliders/gliders.svelte';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { FlightsService, FlightSummary } from '#lib/plugins/api';
  import { services } from '#lib/plugins/services';
  import { logbookLayout } from '#lib/state/logbookLayout.svelte';
  import { toast } from '#lib/state/toast.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { flightRepository } from '#lib/storage';
  import { importFlights, importFromUrls, studioHref } from '#lib/storage/importFlights';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatAirtime, formatDate, formatNumber } from '#lib/ui/format';
  import { createPendingDeletes } from '#lib/ui/pendingDelete';
  import { tagColor } from '#lib/ui/tagColor';
  import { trackAccept, trackFiles } from '#lib/ui/trackFiles';
  import { formatAlt, formatDistance } from '#lib/ui/units';
  import { leagues } from '#lib/xc/leagues';
  import { scoreFlight } from '#lib/xc/score';

  const UNDO_MS = 8000;
  let flights = $state<FlightSummary[]>([]);
  let selected = $state<string[]>([]);
  let errors = $state<string[]>([]);
  let busy = $state(false);
  let ready = $state(false);
  // Missing id = not scored yet, null = nothing scorable or failed.
  let xc = $state<Record<string, XcScore | null>>({});
  let xcRun = 0;
  let by = $state<'year' | 'site' | 'glider' | 'tag'>('year');

  // Id of the flight whose sharing changes. Computing the XC figures can take a few seconds.
  let sharing = $state<string | null>(null);
  let shareError = $state('');

  let editTrack: EditTrackDialog;
  let editing = $state<string | null>(null);
  let draft = $state({
    date: '',
    pilot: '',
    site: '',
    glider: '',
    notes: '',
    tags: [] as string[],
    visibility: visibilityOf({})
  });
  // Tags the clubs of the pilot offer, read when an edit starts.
  let clubTags = $state.raw<string[]>([]);
  let adding = $state(false);
  const manual = $state({
    date: localDate(Date.now()),
    durationMin: 60,
    pilot: '',
    site: '',
    glider: '',
    notes: ''
  });

  const u = $derived(unitPrefs.units);
  let filter = $state<LogFilter>({ ...NO_FILTER });
  let mounted = $state(false);
  const shown = $derived(filterFlights(flights, filter));
  const sum = $derived(totals(shown));
  const km = $derived(shown.reduce((acc, f) => acc + (f.trackKm ?? 0), 0));
  const longest = $derived(Math.max(0, ...shown.map((f) => f.endTime - f.startTime)));
  const longestKm = $derived(Math.max(0, ...shown.map((f) => f.trackKm ?? 0)));
  const highest = $derived(Math.max(0, ...shown.map((f) => f.maxAlt ?? 0)));
  const sites = $derived([...new Set(flights.flatMap((f) => (f.site ? [f.site] : [])))].sort());
  const allTags = $derived([...new Set(flights.flatMap((f) => f.tags ?? []))].sort());
  const tagChoices = $derived([...new Set([...allTags, ...clubTags])].sort());
  const byKeys = $derived(
    allTags.length ? (['year', 'site', 'glider', 'tag'] as const) : (['year', 'site', 'glider'] as const)
  );
  const gliders = $derived([...new Set(flights.flatMap((f) => (f.glider ? [f.glider] : [])))].sort());
  // Minimum track length is always in km, whatever the unit prefs are. shortcut: convert when users ask.
  const chips = $derived(
    (
      [
        ['q', m.logbook_filter_search(), filter.q.trim()],
        ['from', m.logbook_filter_from(), filter.from],
        ['to', m.logbook_filter_to(), filter.to],
        ['site', m.logbook_filter_site(), filter.site],
        ['glider', m.logbook_filter_glider(), filter.glider],
        ['tag', m.logbook_filter_tag(), filter.tag],
        ['minKm', m.logbook_filter_min_km(), filter.minKm || ''],
        ['minMin', m.logbook_filter_min_min(), filter.minMin || '']
      ] as const
    ).filter((c) => c[2] !== '')
  );
  const active = $derived(chips.length > 0);
  let filtersOpen = $state(false);
  let funnel = $state<HTMLButtonElement>();
  const monthFmt = new Intl.DateTimeFormat(getLocale(), { month: 'short', year: 'numeric', timeZone: 'UTC' });
  type Metric = 'airtime' | 'distance' | 'average';
  let metric = $state<Metric>('airtime');
  // Values stay in hours or km, the average divides the bucket sum by its flight count.
  const METRICS = {
    airtime: {
      label: () => m.logbook_metric_airtime(),
      value: (f: FlightSummary) => (f.endTime - f.startTime) / 3_600_000,
      average: false,
      format: (h: number) => formatAirtime(h * 3_600_000)
    },
    distance: {
      label: () => m.logbook_metric_distance(),
      value: (f: FlightSummary) => f.trackKm ?? 0,
      average: false,
      format: (km: number) => formatDistance(km * 1000, u)
    },
    average: {
      label: () => m.logbook_metric_average(),
      value: (f: FlightSummary) => (f.endTime - f.startTime) / 3_600_000,
      average: true,
      format: (h: number) => formatAirtime(h * 3_600_000)
    }
  };
  const cfg = $derived(METRICS[metric]);
  const bucket = (b: { value: number; count: number }) => (cfg.average ? (b.count ? b.value / b.count : 0) : b.value);
  const months = $derived(
    monthly(shown, 12, new Date(), cfg.value).map((b) => ({
      label: monthFmt.format(new Date(b.month + '-01')),
      value: bucket(b)
    }))
  );
  const years = $derived(yearly(shown, cfg.value).map((b) => ({ label: b.year, value: bucket(b) })));
  const points = $derived(Object.fromEntries(Object.entries(xc).flatMap(([id, s]) => (s ? [[id, s.points]] : []))));
  // The Tags view falls back to years once the last tag is gone.
  const view = $derived(by === 'tag' && !allTags.length ? 'year' : by);
  const rows = $derived(breakdown(shown, view));
  const xcTotal = $derived(totalXcPoints(shown, points));
  const xcRows = $derived(
    shown.flatMap((f) => (xc[f.id] ? [{ f, s: xc[f.id]! }] : [])).sort((a, b) => b.s.points - a.s.points)
  );
  const todo = $derived(flights.filter((f) => !f.manual));
  const scored = $derived(todo.filter((f) => f.id in xc).length);
  const TYPES = {
    free: () => m.logbook_xc_short_free(),
    flat: () => m.logbook_xc_short_flat(),
    fai: () => m.logbook_xc_short_fai(),
    oar: () => m.logbook_xc_short_oar()
  };
  const BY_LABELS = {
    year: () => m.logbook_by_year(),
    site: () => m.logbook_by_site(),
    glider: () => m.logbook_by_glider(),
    tag: () => m.logbook_by_tag()
  };

  const COLUMN_LABELS = { main: m.logbook_column_main(), side: m.logbook_column_side() };
  const noFlights = $derived(flights.length === 0);
  const badgesReason = $derived(badgesEmptyReason(flights.length, flights.filter(countsForBadges).length));
  const noBadges = $derived(badgesReason !== null);
  const demoCount = $derived(flights.filter(isDemoFlight).length);
  let dragging = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let editForm = $state<HTMLFormElement>();
  const panels = $derived([
    { id: 'upload', title: () => m.logbook_upload(), body: uploadBody },
    { id: 'flights', title: () => m.logbook_col_flights(), body: flightsBody },
    { id: 'breakdown', title: () => m.logbook_breakdown(), body: breakdownBody, empty: noFlights },
    { id: 'coach', title: () => m.coach_title(), body: coachBody, empty: noFlights },
    { id: 'gliders', title: () => m.gliders_title(), body: glidersBody },
    { id: 'sync', title: () => m.sync_heading(), body: syncBody },
    { id: 'backup', title: () => m.backup_heading(), body: backupBody },
    { id: 'trends', title: () => m.logbook_trends(), body: trendsBody, empty: noFlights },
    { id: 'achievements', title: () => m.achievements_title(), body: achievementsBody, empty: noBadges },
    { id: 'xc', title: () => m.logbook_xc_panel(), body: xcBody, empty: noFlights }
  ]);

  const store = services.use<FlightsService>('updraft/flights@1');

  const checks = $derived(
    profiles.list.flatMap((g) => {
      const notice = checkNotice(g.checkDue, localDate(Date.now()));
      if (!notice) return [];

      const p = { glider: g.name, date: formatDate(g.checkDue!) };
      return [{ id: g.id, notice, text: notice === 'overdue' ? m.gliders_check_overdue(p) : m.gliders_check_soon(p) }];
    })
  );

  const hours = (seconds: number) => formatNumber(seconds / 3600, seconds < 36_000 ? 1 : 0);
  const mins = (min: number) => formatAirtime(min * 60_000);
  const dur = (f: FlightSummary) => formatAirtime(f.endTime - f.startTime);

  async function refresh() {
    flights = (await store.list()).filter((f) => !pendingDeletes.has(f.id));
    selected = selected.filter((id) => flights.some((f) => f.id === id));
    ready = true;
    void scoreMissing();
  }

  /** Loads cached scores first, then scores the rest one flight at a time. A newer run supersedes this one. */
  async function scoreMissing(reset = false) {
    const run = ++xcRun;
    const league = xcPrefs.league;
    if (reset) xc = {};
    const missing = [];
    for (const f of flights.filter((f) => !f.manual && !(f.id in xc))) {
      let score: XcScore | null | undefined;
      try {
        score = await flightRepository.getXcScore(f.id, league);
      } catch (err) {
        console.error('Could not read XC score', err);
      }

      if (run !== xcRun) return;
      if (score === undefined) missing.push(f.id);
      else xc[f.id] = score;
    }

    for (const id of missing) {
      let score: XcScore | null;
      try {
        const fixes = await store.track(id);
        score = fixes ? await scoreFlight([...fixes], league) : null;
        await flightRepository.putXcScore(id, league, score);
      } catch (err) {
        console.error('Could not score flight', err);
        score = null;
      }

      if (run !== xcRun) return;
      xc[id] = score;
    }
  }

  function setLeague(league: string) {
    xcPrefs.set(league);
    void scoreMissing(true);
  }

  const openStudio = (ids: string[]) => goto(studioHref(ids));

  async function importFiles(files: File[]) {
    await runImport(() => importFlights(files));
  }

  async function runImport(run: () => Promise<{ ids: string[]; errors: string[] }>) {
    busy = true;
    const result = await run();
    errors = result.errors;
    busy = false;
    await refresh();
    if (result.ids.length && errors.length === 0) void openStudio(result.ids);
  }

  async function loadDemo() {
    const demo = buildDemoFlights();
    for (const f of demo) await store.save(f);
    toast(m.logbook_demo_loaded({ count: demo.length }));
    void openStudio(demo.map((f) => f.id));
  }

  // The delete runs late, so the sync engine sees nothing until the undo time is over.
  const pendingDeletes = createPendingDeletes(async (id) => {
    await store.delete(id);
    await refresh();
  }, UNDO_MS);

  async function remove(f: FlightSummary) {
    pendingDeletes.schedule(f.id);
    await refresh();
    toast(m.logbook_deleted({ pilot: f.pilot, date: f.date }), {
      ms: UNDO_MS,
      action: {
        label: m.common_undo(),
        run: () => {
          if (pendingDeletes.undo(f.id)) void refresh();
        }
      },
      onclose: () => pendingDeletes.flush(f.id)
    });
  }

  async function removeDemo() {
    const demo = flights.filter(isDemoFlight);
    for (const f of demo) await store.delete(f.id);
    await refresh();
    toast(m.logbook_demo_removed({ count: demo.length }));
  }

  function dropFiles(e: DragEvent) {
    dragging = false;
    if (noFlights || syncClient.readOnly) return;
    e.preventDefault();
    const files = trackFiles(e.dataTransfer?.files);
    if (files.length) void importFiles(files);
  }

  function dragOver(e: DragEvent) {
    if (noFlights || syncClient.readOnly || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragging = true;
  }

  async function setShare(f: FlightSummary, clubIds: string[]) {
    await changeShare(f, () => shareFlight(f.id, clubIds));
  }

  async function changeShare(f: FlightSummary, run: () => Promise<void>) {
    sharing = f.id;
    shareError = '';
    try {
      await run();
      await refresh();
    } catch (err) {
      shareError = m.club_share_error({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      sharing = null;
    }
  }

  function edit(f: FlightSummary) {
    editing = f.id;
    // Tags are a hint only, a failed read leaves the pilot with their own tags.
    void syncClient
      .allClubTags()
      .then((t) => (clubTags = t))
      .catch(() => {});
    draft = {
      date: f.date,
      pilot: f.pilot,
      site: f.site ?? '',
      glider: f.glider ?? '',
      notes: f.notes ?? '',
      tags: [...(f.tags ?? [])],
      visibility: visibilityOf(f)
    };
    void tick().then(() => editForm?.scrollIntoView({ block: 'nearest' }));
  }

  async function saveEdit() {
    if (!editing) return;
    await store.updateMeta(editing, {
      date: draft.date || undefined,
      pilot: draft.pilot.trim() || 'Unknown',
      site: draft.site.trim() || null,
      glider: draft.glider.trim() || null,
      notes: draft.notes,
      tags: cleanTags(draft.tags)
    });
    const f = flights.find((x) => x.id === editing);
    if (f && draft.visibility !== visibilityOf(f)) {
      const level = draft.visibility;
      await changeShare(f, () =>
        setVisibility(
          f.id,
          level,
          syncClient.clubs.map((c) => c.id)
        )
      );
    }

    editing = null;
    await refresh();
  }

  async function addManual(e: SubmitEvent) {
    e.preventDefault();
    await store.saveManual({
      date: manual.date,
      durationMin: manual.durationMin,
      pilot: manual.pilot.trim() || 'Unknown',
      site: manual.site.trim() || null,
      glider: manual.glider.trim() || null,
      notes: manual.notes
    });
    adding = false;
    await refresh();
  }

  /** Filters to one day, the same day again shows all dates. */
  function showDay(date: string) {
    const next = filter.from === date && filter.to === date ? '' : date;
    filter = { ...filter, from: next, to: next };
  }

  function clearChip(key: (typeof chips)[number][0]) {
    filter = { ...filter, [key]: NO_FILTER[key] };
  }

  $effect(() => {
    const q = filterToQuery(filter);
    if (mounted) untrack(() => void replaceState(q.size ? `?${q}` : location.pathname, {}));
  });

  onMount(() => {
    filter = filterFromQuery(new URL(location.href).searchParams);
    mounted = true;
    // Chromium: track files opened with the installed app arrive here (file_handlers in the manifest).
    window.launchQueue?.setConsumer((params) => {
      void Promise.all(params.files.map((handle) => handle.getFile())).then(importFiles);
    });
    void refresh();
    void profiles.load();
    // A page that closes in the undo time still deletes. The write may not finish, so the flight can return.
    const unload = () => pendingDeletes.flushAll();
    window.addEventListener('pagehide', unload);
    // Records pulled from the server show up without a reload.
    const off = syncClient.onApplied(() => {
      void refresh();
      void profiles.load();
    });

    return () => {
      window.removeEventListener('pagehide', unload);
      off();
      pendingDeletes.flushAll();
    };
  });
  onDestroy(() => xcRun++);
</script>

{#snippet emptyNotice()}
  <p class="empty-notice">{m.logbook_empty_notice()}</p>
{/snippet}

{#snippet trendsBody()}
  {#if noFlights}
    {@render emptyNotice()}
  {:else}
    <div class="head">
      <div class="seg" role="group" aria-label={m.logbook_metric()}>
        {#each Object.keys(METRICS) as k (k)}
          <button aria-pressed={metric === k} onclick={() => (metric = k as Metric)}>
            {METRICS[k as Metric].label()}
          </button>
        {/each}
      </div>
    </div>
    <div class="trends">
      <BarChart bars={months} label={m.logbook_trend_months({ metric: cfg.label() })} format={cfg.format} />
      <BarChart bars={years} label={m.logbook_trend_years({ metric: cfg.label() })} format={cfg.format} />
    </div>
  {/if}
{/snippet}

{#snippet coachBody()}
  {#if noFlights}
    {@render emptyNotice()}
  {:else}
    <Coach
      {flights}
      {shown}
      calendar={filterFlights(flights, { ...filter, from: '', to: '' })}
      day={filter.from === filter.to ? filter.from : ''}
      onday={showDay}
    />
  {/if}
{/snippet}

{#snippet achievementsBody()}
  {#if badgesReason === 'no-flights'}
    {@render emptyNotice()}
  {:else if badgesReason}
    <p class="empty-notice">{m.logbook_empty_badges()}</p>
  {:else}
    <Achievements {flights} />
  {/if}
{/snippet}

{#snippet breakdownBody()}
  {#if noFlights}
    {@render emptyNotice()}
  {:else}
    <div class="head">
      <div class="seg" role="group" aria-label={m.logbook_group_by()}>
        {#each byKeys as k (k)}
          <button aria-pressed={view === k} onclick={() => (by = k)}>
            {BY_LABELS[k]()}
          </button>
        {/each}
      </div>
    </div>
    <table>
      <thead>
        <tr>
          <th>{BY_LABELS[by]()}</th><th class="num">{m.logbook_col_flights()}</th><th class="num">
            {m.logbook_col_hours()}
          </th><th class="num hide">{m.logbook_col_longest()}</th><th class="num hide">
            {m.export_row_max_altitude()}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.label)}
          <tr>
            <td>{r.label}</td>
            <td class="num">{r.flights}</td>
            <td class="num">{formatNumber(r.hours, 1)}</td>
            <td class="num hide">{mins(r.longestMin)}</td>
            <td class="num hide">{r.maxAlt === undefined ? '–' : formatAlt(r.maxAlt, u)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
{/snippet}

{#snippet xcBody()}
  {#if noFlights}
    {@render emptyNotice()}
  {:else}
    <div class="head">
      <label class="league">
        {m.xc_league()}
        <select value={xcPrefs.league} onchange={(e) => setLeague(e.currentTarget.value)}>
          {#each leagues() as l (l.id)}<option value={l.id}>{l.label}</option>{/each}
        </select>
      </label>
      {#if ready && scored < todo.length}<span class="muted">
          {m.logbook_scoring({ scored, total: todo.length })}
        </span>{/if}
    </div>
    <p>{m.logbook_xc_points()}: <strong>{formatNumber(xcTotal, 2)}</strong></p>
    {#if xcRows.length}
      <table>
        <thead>
          <tr>
            <th>{m.export_row_date()}</th><th>{m.logbook_col_xc_type()}</th><th class="num">
              {m.logbook_col_distance()}
            </th><th class="num">{m.logbook_col_points()}</th>
          </tr>
        </thead>
        <tbody>
          {#each xcRows as { f, s } (f.id)}
            <tr>
              <td><a href={studioHref([f.id])}>{formatDate(f.date)}</a></td>
              <td>{TYPES[s.type]()}</td>
              <td class="num">{formatDistance(s.distance, u)}</td>
              <td class="num">{formatNumber(s.points, 2)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  {/if}
{/snippet}

{#snippet uploadBody()}
  <div class="upload">
    {#if noFlights}
      <Dropzone onfiles={importFiles} {busy} disabled={syncClient.readOnly} />
      <UrlOpen onurl={(u) => void runImport(() => importFromUrls([u]))} {busy} disabled={syncClient.readOnly} />
    {:else}
      <!-- Compact bar. A file dropped anywhere on the page is imported too. -->
      <div class="import" class:over={dragging}>
        <input
          bind:this={fileInput}
          type="file"
          hidden
          multiple
          accept={trackAccept()}
          onchange={(e) => {
            const files = trackFiles(e.currentTarget.files);
            e.currentTarget.value = '';
            if (files.length) void importFiles(files);
          }}
        />
        <button
          type="button"
          disabled={busy || syncClient.readOnly}
          title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
          onclick={() => fileInput?.click()}
        >
          {busy ? m.drop_processing() : m.logbook_add_files()}
        </button>
        <UrlOpen onurl={(u) => void runImport(() => importFromUrls([u]))} {busy} disabled={syncClient.readOnly} />
      </div>
    {/if}
    {#if errors.length}
      <ul class="errors">
        {#each errors as e (e)}<li>{e}</li>{/each}
      </ul>
    {/if}
    {#if ready && noFlights}
      <p class="muted">
        {m.logbook_no_igc()}
        <button
          onclick={loadDemo}
          disabled={syncClient.readOnly}
          title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
        >
          {m.logbook_load_demo()}
        </button>
      </p>
    {/if}
  </div>
{/snippet}

{#snippet flightsBody()}
  <div class="head">
    <div class="actions">
      <button
        onclick={() => (adding = !adding)}
        aria-expanded={adding}
        disabled={syncClient.readOnly}
        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      >
        {m.logbook_add_manual()}
      </button>
      <button disabled={!selected.length} onclick={() => openStudio(selected)}>
        {m.logbook_studio_selected({ count: selected.length })}
      </button>
      {#if demoCount}
        <button onclick={removeDemo} disabled={syncClient.readOnly}>{m.logbook_remove_demo()}</button>
      {/if}
    </div>
  </div>

  {#if adding}
    <form class="form" onsubmit={addManual}>
      <label>{m.export_row_date()} <input type="date" required bind:value={manual.date} /></label>
      <label>
        {m.logbook_duration_min()} <input type="number" min="1" required bind:value={manual.durationMin} />
      </label>
      <label>{m.export_row_pilot()} <input bind:value={manual.pilot} /></label>
      <label>{m.export_row_site()} <input bind:value={manual.site} /></label>
      <label>{m.export_row_glider()} <input bind:value={manual.glider} /></label>
      <label class="wide">{m.logbook_col_notes()} <textarea rows="2" bind:value={manual.notes}></textarea></label>
      <div class="actions">
        <button type="submit">{m.common_save()}</button><button type="button" onclick={() => (adding = false)}>
          {m.common_cancel()}
        </button>
      </div>
    </form>
  {/if}

  <p class="errors" role="alert">{shareError}</p>

  {#if active && flights.length && !shown.length}
    <p class="muted">{m.logbook_filter_none()}</p>
  {:else if shown.length}
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th><span class="sr">{m.logbook_col_select()}</span></th><th>{m.export_row_date()}</th><th>
              {m.export_row_pilot()}
            </th><th class="hide narrow-hide">{m.export_row_site()}</th><th class="hide wide-only">
              {m.export_row_glider()}
            </th>
            <th class="num">{m.export_row_duration()}</th><th class="num hide">{m.logbook_col_distance()}</th><th
              class="num hide wide-only"
            >
              {m.export_row_max_altitude()}
            </th><th><span class="sr">{m.logbook_col_actions()}</span></th>
          </tr>
        </thead>
        <tbody>
          {#each shown as f (f.id)}
            <tr>
              <td>
                <input
                  type="checkbox"
                  value={f.id}
                  bind:group={selected}
                  disabled={f.manual}
                  aria-label={m.logbook_select_aria({ pilot: f.pilot, date: f.date })}
                />
              </td>
              <td class="nowrap">{formatDate(f.date)}</td>
              <td class="name">
                {#if f.manual}{f.pilot}{:else}<a href={studioHref([f.id])}>{f.pilot}</a>{/if}
                {#if f.notes}<span title={f.notes} aria-label={m.logbook_has_notes()}>✎</span>{/if}
                {#each f.tags ?? [] as t (t)}
                  <span class="tagchip" style:--tag={tagColor(t)}>{t}</span>
                {/each}
              </td>
              <td class="muted hide narrow-hide">{f.site ?? '–'}</td>
              <td class="muted hide wide-only">{f.glider ?? '–'}</td>
              <td class="num">{dur(f)}</td>
              <td class="num hide">{f.trackKm === undefined ? '–' : formatDistance(f.trackKm * 1000, u)}</td>
              <td class="num hide wide-only">{f.maxAlt === undefined ? '–' : formatAlt(f.maxAlt, u)}</td>
              <td class="more">
                <Menu label={m.logbook_actions_aria({ pilot: f.pilot, date: f.date })}>
                  <button
                    type="button"
                    onclick={() => edit(f)}
                    disabled={syncClient.readOnly}
                    title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
                    aria-label={m.logbook_edit_aria({ pilot: f.pilot, date: f.date })}
                  >
                    {m.common_edit()}
                  </button>
                  {#if !f.manual}
                    <button
                      type="button"
                      onclick={() => editTrack.open(f.id)}
                      disabled={syncClient.readOnly}
                      title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
                      aria-label={m.edit_track_open_aria({ pilot: f.pilot, date: f.date })}
                    >
                      {m.edit_track_open()}
                    </button>
                    {#each syncClient.clubs as c (c.id)}
                      {@const shared = f.clubs ?? []}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={shared.includes(c.id)}
                        disabled={sharing !== null || syncClient.readOnly}
                        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
                        aria-label={syncClient.clubs.length === 1
                          ? m.club_share_aria({ pilot: f.pilot, date: f.date })
                          : undefined}
                        onclick={() =>
                          setShare(f, shared.includes(c.id) ? shared.filter((x) => x !== c.id) : [...shared, c.id])}
                      >
                        {sharing === f.id
                          ? m.club_sharing()
                          : `${shared.includes(c.id) ? '✓ ' : ''}${syncClient.clubs.length > 1 ? m.club_share_with({ club: c.name }) : m.club_share()}`}
                      </button>
                    {/each}
                    {#if syncClient.clubs.length && (f.clubs ?? []).length}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={f.allowOriginal === true}
                        disabled={sharing !== null || syncClient.readOnly}
                        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
                        aria-label={m.club_allow_original_aria({ pilot: f.pilot, date: f.date })}
                        onclick={() => {
                          const allowOriginal = f.allowOriginal !== true;
                          void changeShare(f, () => store.updateMeta(f.id, { allowOriginal }));
                        }}
                      >
                        {f.allowOriginal === true ? '✓ ' : ''}{m.club_allow_original()}
                      </button>
                    {/if}
                  {/if}
                  <button
                    type="button"
                    onclick={() => remove(f)}
                    disabled={syncClient.readOnly}
                    title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
                    aria-label={m.logbook_delete_aria({ pilot: f.pilot, date: f.date })}
                  >
                    {m.common_delete()}
                  </button>
                </Menu>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  <!-- Outside the scroll box, so the form is never clipped. -->
  {#if editing}
    {@const f = flights.find((x) => x.id === editing)}
    <form
      bind:this={editForm}
      class="form edit"
      aria-label={f ? m.logbook_edit_aria({ pilot: f.pilot, date: f.date }) : undefined}
      onsubmit={(e) => {
        e.preventDefault();
        void saveEdit();
      }}
    >
      <label>{m.export_row_date()} <input type="date" required bind:value={draft.date} /></label>
      <label>{m.export_row_pilot()} <input bind:value={draft.pilot} /></label>
      <label>{m.export_row_site()} <input bind:value={draft.site} /></label>
      <label>{m.export_row_glider()} <input bind:value={draft.glider} /></label>
      <label class="wide">
        {m.logbook_col_notes()} <textarea rows="2" bind:value={draft.notes}></textarea>
      </label>
      <div class="wide">
        {m.logbook_tags()}
        <TagInput bind:tags={draft.tags} suggestions={tagChoices} />
      </div>
      {#if f?.hasTrack && (syncClient.hasDiscover || syncClient.clubs.length > 0)}
        <label>
          {m.visibility_label()}
          <select bind:value={draft.visibility} disabled={syncClient.readOnly}>
            <option value="private">{m.visibility_private()}</option>
            {#if syncClient.clubs.length}<option value="club">{m.visibility_club()}</option>{/if}
            {#if syncClient.canPublish || visibilityOf(f) === 'public'}
              <option value="public">{m.visibility_public()}</option>
            {/if}
          </select>
        </label>
      {/if}
      <div class="actions">
        <button type="submit">{m.common_save()}</button>
        <button type="button" onclick={() => (editing = null)}>{m.common_cancel()}</button>
      </div>
    </form>
  {/if}
{/snippet}

{#snippet glidersBody()}
  <GlidersPanel {flights} {points} ondone={refresh} />
{/snippet}

{#snippet syncBody()}
  <Sync />
{/snippet}

{#snippet backupBody()}
  <Backup ondone={refresh} />
{/snippet}

<svelte:window
  onkeydown={(e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !filtersOpen) return;
    filtersOpen = false;
    funnel?.focus();
  }}
  ondragover={dragOver}
  ondrop={dropFiles}
  ondragleave={(e) => !e.relatedTarget && (dragging = false)}
/>

<EditTrackDialog bind:this={editTrack} onsaved={refresh} />

<div class="logbook">
  <header>
    <h1 class="sr">{m.home_logbook_title()}</h1>
    <dl class="readouts" aria-busy={!ready}>
      <div>
        <dt>{m.home_hours_flown()}</dt>
        <dd>{ready ? hours(sum.seconds) : '–'}</dd>
      </div>
      <div>
        <dt>{m.home_flights()}</dt>
        <dd>{ready ? sum.flights : '–'}</dd>
      </div>
      <div>
        <dt>{m.logbook_distance()}</dt>
        <dd>{ready && km ? formatDistance(km * 1000, u) : '–'}</dd>
      </div>
      <div>
        <dt>{m.logbook_longest()}</dt>
        <dd>{ready && longest ? formatAirtime(longest) : '–'}</dd>
      </div>
      <div>
        <dt>{m.logbook_longest_track()}</dt>
        <dd>{ready && longestKm ? formatDistance(longestKm * 1000, u) : '–'}</dd>
      </div>
      <div>
        <dt>{m.logbook_highest()}</dt>
        <dd>{ready && highest ? formatAlt(highest, u) : '–'}</dd>
      </div>
    </dl>
  </header>

  <search class="filters">
    <div class="bar">
      <label class="field grow">
        {m.logbook_filter_search()}
        <input
          type="search"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="none"
          spellcheck="false"
          enterkeyhint="search"
          bind:value={filter.q}
        />
      </label>
      <button
        type="button"
        bind:this={funnel}
        class="icon funnel"
        aria-expanded={filtersOpen}
        aria-controls="logbook-filter-fields"
        aria-label={m.logbook_filter_summary()}
        title={m.logbook_filter_summary()}
        onclick={() => (filtersOpen = !filtersOpen)}
      >
        <Funnel size={16} aria-hidden="true" />
        {#if hasExtraFilter(filter)}<span class="dot"></span>{/if}
      </button>
    </div>
    {#if filtersOpen}
      <div class="fields" id="logbook-filter-fields">
        <label class="field">{m.logbook_filter_from()} <input type="date" bind:value={filter.from} /></label>
        <label class="field">{m.logbook_filter_to()} <input type="date" bind:value={filter.to} /></label>
        <label class="field">
          {m.logbook_filter_site()}
          <input list="logbook-sites" autocomplete="off" bind:value={filter.site} />
        </label>
        <label class="field">
          {m.logbook_filter_glider()}
          <input list="logbook-gliders" autocomplete="off" bind:value={filter.glider} />
        </label>
        {#if allTags.length}
          <label class="field">
            {m.logbook_filter_tag()}
            <input list="logbook-tags" autocomplete="off" bind:value={filter.tag} />
          </label>
        {/if}
        <label class="field">
          {m.logbook_filter_min_km()}
          <input
            type="number"
            min="0"
            step="any"
            placeholder={m.logbook_filter_any()}
            value={filter.minKm || ''}
            oninput={(e) => (filter.minKm = e.currentTarget.valueAsNumber || 0)}
          />
        </label>
        <label class="field">
          {m.logbook_filter_min_min()}
          <input
            type="number"
            min="0"
            step="any"
            placeholder={m.logbook_filter_any()}
            value={filter.minMin || ''}
            oninput={(e) => (filter.minMin = e.currentTarget.valueAsNumber || 0)}
          />
        </label>
      </div>
    {/if}
    <datalist id="logbook-sites">
      {#each sites as s (s)}<option value={s}></option>{/each}
    </datalist>
    <datalist id="logbook-gliders">
      {#each gliders as g (g)}<option value={g}></option>{/each}
    </datalist>
    <datalist id="logbook-tags">
      {#each allTags as t (t)}<option value={t}></option>{/each}
    </datalist>
    {#if active}
      <div class="chips">
        {#each chips as [key, label, value] (key)}
          <button
            type="button"
            class="chip"
            aria-label={m.logbook_filter_remove({ label: `${label}: ${value}` })}
            onclick={() => clearChip(key)}
          >
            {label}: {value} ✕
          </button>
        {/each}
        {#if chips.length > 1}
          <button type="button" onclick={() => (filter = { ...NO_FILTER })}>{m.logbook_filter_clear_all()}</button>
        {/if}
      </div>
    {/if}
    <p class="sr" role="status">
      {active && ready ? m.logbook_filter_status({ shown: shown.length, total: flights.length }) : ''}
    </p>
  </search>

  {#if checks.length}
    <ul class="checks" aria-label={m.gliders_check_title()}>
      {#each checks as c (c.id)}
        <li class:overdue={c.notice === 'overdue'}>{c.text}</li>
      {/each}
    </ul>
  {/if}

  <div class="columns">
    <PanelColumn layout={logbookLayout} column="main" label={COLUMN_LABELS.main} labels={COLUMN_LABELS} {panels} />
    <PanelColumn layout={logbookLayout} column="side" label={COLUMN_LABELS.side} labels={COLUMN_LABELS} {panels} />
  </div>
  <p class="sr" role="status">{panelStatus.text}</p>
</div>

<style>
  .logbook {
    display: grid;
    gap: var(--space-6);
  }
  /* The wide table scrolls inside its panel instead of running under the side column. */
  .scroll {
    overflow-x: auto;
    container: flights / inline-size;
  }
  /* The main column is about 570px at 1440px, so the secondary columns give way to the name. */
  @container flights (max-width: 680px) {
    .wide-only {
      display: none;
    }
  }
  @container flights (max-width: 460px) {
    .narrow-hide {
      display: none;
    }
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
    gap: var(--space-4);
    align-items: start;
  }
  header {
    display: flex;
    align-items: end;
    justify-content: space-between;
    gap: var(--space-4);
    flex-wrap: wrap;
  }
  .readouts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-6);
    margin: 0;
  }
  .readouts div {
    display: grid;
    justify-items: end;
  }
  .readouts dt {
    order: 2;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .readouts dd {
    margin: 0;
    font: 500 30px/1 var(--display);
    font-variant-numeric: tabular-nums;
  }
  .filters {
    display: grid;
    gap: var(--space-2);
  }
  .bar,
  .chips {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
  }
  /* Fixed row, so the funnel never jumps when the fields open. */
  .bar {
    flex-wrap: nowrap;
  }
  .field {
    display: grid;
    gap: var(--space-half);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .grow {
    flex: 1 1 14em;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
    max-width: 32rem;
  }
  .fields input {
    width: 100%;
    min-width: 0;
  }
  .funnel {
    position: relative;
  }
  .funnel[aria-expanded='true'] {
    background: var(--primary-dim);
    border-color: var(--primary);
    color: var(--primary-hi);
  }
  .dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--primary);
  }
  .chip {
    border-radius: 999px;
    font-size: var(--text-sm);
  }
  .tagchip {
    display: inline-block;
    margin-left: var(--space-1);
    padding: 0 var(--space-2);
    border: 1px solid var(--tag);
    background: color-mix(in srgb, var(--tag) 18%, transparent);
    border-radius: 999px;
    font-size: var(--text-sm);
  }
  .trends {
    display: grid;
    gap: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    flex-wrap: wrap;
  }
  .league {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .league select {
    min-width: 12em;
  }
  .seg {
    display: flex;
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
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    text-align: left;
    font-weight: 500;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  /* The name takes the slack and ellipsizes, so the figures never wrap. */
  tbody td {
    height: 44px;
  }
  td.name {
    width: 100%;
    max-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  td.more {
    width: 1%;
    text-align: right;
  }
  /* The card edge already closes the table. */
  tbody tr:last-child > * {
    border-bottom: 0;
  }
  td a {
    color: var(--text);
    font-weight: 600;
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .empty-notice {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
  .upload {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .import {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px dashed transparent;
    border-radius: var(--radius);
  }
  .import.over {
    border-color: var(--primary-hi);
    background: var(--primary-dim);
  }
  .import :global(form) {
    flex: 1 1 16em;
  }
  .muted {
    color: var(--muted);
  }
  .errors {
    margin: 0;
    color: var(--danger);
  }
  .checks {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .overdue {
    color: var(--danger);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--space-2);
    padding: var(--space-3);
    margin-bottom: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .form label,
  .form div.wide {
    display: grid;
    gap: var(--space-half);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .form .wide,
  .form .actions {
    grid-column: 1 / -1;
  }
  .form input,
  .form textarea {
    width: 100%;
    min-width: 0;
  }
  @media (max-width: 800px) {
    /* Same breakpoint as the studio: one column, the main column (flights) first. */
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 700px) {
    .trends {
      grid-template-columns: 1fr;
    }
    .hide {
      display: none;
    }
    /* Five readouts wrap unevenly in a flex row, a 3-column grid keeps them aligned. */
    .readouts {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-4) var(--space-3);
      width: 100%;
    }
    .readouts div {
      justify-items: start;
    }
    .readouts dd {
      font-size: 24px;
    }
  }
</style>
