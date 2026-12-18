<script lang="ts">
  import { onMount } from 'svelte';

  import LiveMap from '#lib/components/live/LiveMap.svelte';
  import { ageMinutes, isStale, navigateLinks, type Range, rangeFrom, REFRESH_MS, sortPilots } from '#lib/live/live';
  import { saveTrailAsFlight } from '#lib/live/save';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { LivePilot, TrackerSourceName } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatClock } from '#lib/ui/format';
  import { formatAlt, formatSpeed, formatVario } from '#lib/ui/units';

  const SOURCES: Record<TrackerSourceName, () => string> = {
    inreach: () => m.livetrack_source_inreach(),
    spot: () => m.livetrack_source_spot(),
    ogn: () => m.livetrack_source_ogn()
  };
  const DIRECTIONS = {
    n: () => m.livetrack_dir_n(),
    ne: () => m.livetrack_dir_ne(),
    e: () => m.livetrack_dir_e(),
    se: () => m.livetrack_dir_se(),
    s: () => m.livetrack_dir_s(),
    sw: () => m.livetrack_dir_sw(),
    w: () => m.livetrack_dir_w(),
    nw: () => m.livetrack_dir_nw()
  };

  let pilots = $state.raw<LivePilot[]>([]);
  let now = $state(Date.now());
  let clubId = $state('');
  let selected = $state<string | null>(null);
  let me = $state.raw<{ lat: number; lon: number } | null>(null);
  let loaded = $state(false);
  let error = $state('');
  let locateError = $state('');
  let notice = $state('');
  let saving = $state<string | null>(null);
  let map = $state<LiveMap>();
  // Counts requests, so a slow answer for another club does not replace a newer list.
  let run = 0;

  const u = $derived(unitPrefs.units);
  const sorted = $derived(sortPilots(pilots, now));
  const canLocate = typeof navigator !== 'undefined' && 'geolocation' in navigator;

  const failure = (e: unknown) => m.livetrack_error({ error: e instanceof Error ? e.message : String(e) });

  async function refresh() {
    const mine = ++run;
    try {
      const list = await syncClient.liveApi().listLive(clubId);
      if (mine !== run) return;

      pilots = list;
      // A tracker that left the list cannot stay selected.
      if (selected && !list.some((x) => x.trackerId === selected)) selected = null;
      now = Date.now();
      loaded = true;
      error = '';
    } catch (e) {
      if (mine === run) error = failure(e);
    }
  }

  function locate() {
    locateError = '';
    navigator.geolocation.getCurrentPosition(
      (p) => (me = { lat: p.coords.latitude, lon: p.coords.longitude }),
      () => (locateError = m.livetrack_locate_failed()),
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 }
    );
  }

  async function saveTrail(p: LivePilot) {
    saving = p.trackerId;
    error = '';
    notice = '';
    try {
      const r = await saveTrailAsFlight(syncClient.liveApi(), p, {
        pilot: syncClient.session?.user ?? '',
        sourceName: m.livetrack_flight_source({ label: p.label }),
        notes: m.livetrack_flight_notes()
      });

      if ('error' in r) {
        error = r.error === 'no_altitude' ? m.livetrack_save_no_altitude() : m.livetrack_save_empty();
      } else {
        notice = r.updated
          ? m.livetrack_saved_updated()
          : r.existing
            ? m.livetrack_saved_existing()
            : m.livetrack_saved();
      }
    } catch (e) {
      error = failure(e);
    } finally {
      saving = null;
    }
  }

  function select(p: LivePilot) {
    selected = p.trackerId;
    if (p.last) map?.flyTo(p.last.lat, p.last.lon);
  }

  const range = (p: LivePilot): Range | null => (me && p.last ? rangeFrom(me, p.last, u) : null);

  onMount(() => void syncClient.init());

  // Asks again every 30 s while the tab is visible. A hidden tab stops, and shows fresh data when it returns.
  $effect(() => {
    if (!syncClient.hasLive) return;

    void refresh();
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => clearInterval(timer);
    const start = () => {
      stop();
      timer = setInterval(() => void refresh(), REFRESH_MS);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === 'visible') start();

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  });
  // Scrolls the list to the pilot picked on the map.
  $effect(() => {
    if (selected) document.getElementById(`live-${selected}`)?.scrollIntoView({ block: 'nearest' });
  });
</script>

<svelte:head>
  <title>{m.livetrack_title()}</title>
</svelte:head>

<div class="live">
  <h1 class="sr">{m.livetrack_title()}</h1>

  {#if !syncClient.ready}
    <p class="muted" role="status">{m.club_loading()}</p>
  {:else if !syncClient.hasLive}
    <p class="muted">{m.livetrack_unavailable()}</p>
    <p class="muted"><a href="/">{m.club_about_link()}</a></p>
  {:else}
    <div class="bar">
      <label>
        {m.livetrack_club_filter()}
        <select bind:value={clubId}>
          <option value="">{m.livetrack_all_clubs()}</option>
          {#each syncClient.clubs as c (c.id)}
            <option value={c.id}>{c.name}</option>
          {/each}
        </select>
      </label>
      <button type="button" onclick={() => void refresh()}>{m.livetrack_refresh()}</button>
      {#if canLocate}<button type="button" onclick={locate}>{m.livetrack_locate()}</button>{/if}
      {#if loaded}<span class="muted">{m.livetrack_updated({ time: formatClock(now) })}</span>{/if}
    </div>

    <div role="alert">{error}</div>
    <div role="alert">{locateError}</div>
    <p class="notice" role="status">
      {notice}
      {#if notice}<a href="/">{m.livetrack_open_logbook()}</a>{/if}
    </p>

    <LiveMap bind:this={map} {pilots} {now} {selected} {me} onselect={(id) => (selected = id)} />

    {#if loaded && !pilots.length}
      <p class="muted">{m.livetrack_empty()}</p>
    {/if}

    <ul class="pilots">
      {#each sorted as p (p.trackerId)}
        {@const stale = isStale(p, now)}
        {@const r = range(p)}
        {@const nav = p.last ? navigateLinks(p.last, p.label) : null}
        <li id="live-{p.trackerId}" class:selected={selected === p.trackerId} class:stale class:sos={p.sos}>
          <button type="button" class="name" onclick={() => select(p)}>
            <strong>{p.label || m.livetrack_unnamed()}</strong>
            {#if p.mine}<span class="tag">{m.livetrack_mine()}</span>{/if}
            {#if p.sos}<span class="tag danger">{m.livetrack_sos()}</span>{/if}
            <span class="muted">{SOURCES[p.source]()}</span>
          </button>
          {#if p.last}
            {@const last = p.last}
            <span class="facts">
              <span>
                {formatClock(last.t)}
                {#if stale}({m.livetrack_stale({ minutes: ageMinutes(last.t, now) })}){/if}
              </span>
              <!-- Unknown values arrive as 0, or a negative speed. -->
              {#if last.alt > 0}<span>{formatAlt(last.alt, u)}</span>{/if}
              {#if last.speed >= 0}<span>{formatSpeed(last.speed, u)}</span>{/if}
              {#if last.vario !== 0}<span>{formatVario(last.vario, u)}</span>{/if}
              {#if r}<span>
                  {m.livetrack_from_you({
                    distance: r.distance,
                    direction: DIRECTIONS[r.direction](),
                    bearing: r.bearing
                  })}
                </span>{/if}
            </span>
          {:else}
            <span class="muted">{m.livetrack_no_fix()}</span>
          {/if}
          <span class="actions">
            {#if nav}
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a geo link opens the map app -->
              <a href={nav.geo}>{m.livetrack_navigate()}</a>
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external map page -->
              <a href={nav.web} target="_blank" rel="noopener noreferrer">{m.livetrack_navigate_web()}</a>
            {/if}
            {#if p.mine}
              <button type="button" disabled={saving === p.trackerId} onclick={() => void saveTrail(p)}>
                {m.livetrack_save_trail()}
              </button>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .live {
    display: grid;
    gap: var(--space-3);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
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
  .pilots {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pilots li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .pilots li.selected {
    border-color: var(--accent, currentColor);
  }
  .pilots li.stale {
    opacity: 0.55;
  }
  .pilots li.sos {
    border-color: var(--danger);
    border-width: 2px;
  }
  .name {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    text-align: left;
    background: none;
    border: 0;
    color: inherit;
  }
  .tag {
    padding: 0 var(--space-1);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    font-size: var(--text-sm, 0.85em);
  }
  .tag.danger {
    color: #fff;
    background: var(--danger);
    border-color: var(--danger);
  }
  .facts,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
</style>
