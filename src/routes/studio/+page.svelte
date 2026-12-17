<script lang="ts">
  import type { Flight } from '@linogics/updraft-analysis/domain/model';
  import { onDestroy, onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  import { airspaceChecks } from '#lib/airspace/airspaceChecks.svelte';
  import { openAirFiles } from '#lib/airspace/openairFiles.svelte';
  import { airspacePrefs } from '#lib/airspace/prefs.svelte';
  import { useAirspaces } from '#lib/airspace/studioAirspaces.svelte';
  import CesiumView from '#lib/components/CesiumView.svelte';
  import LoadScreen from '#lib/components/LoadScreen.svelte';
  import MeasureCard from '#lib/components/measure/MeasureCard.svelte';
  import MiniMap from '#lib/components/MiniMap.svelte';
  import NavRail from '#lib/components/NavRail.svelte';
  import PlayerBar from '#lib/components/PlayerBar.svelte';
  import SideDrawer from '#lib/components/SideDrawer.svelte';
  import Splitter from '#lib/components/Splitter.svelte';
  import Dock from '#lib/components/studio/Dock.svelte';
  import { panelStatus } from '#lib/components/studio/panelActions.svelte';
  import { drag } from '#lib/components/studio/panelDrag.svelte';
  import PanelWatch from '#lib/components/studio/PanelWatch.svelte';
  import Toolbar from '#lib/components/Toolbar.svelte';
  import TopBar from '#lib/components/TopBar.svelte';
  import TrackLegend from '#lib/components/TrackLegend.svelte';
  import { loadRuntimeConfig } from '#lib/config';
  import { loadFlights } from '#lib/data/loadFlights';
  import { discoverSource, loadPublicFlights, loadPublicScene } from '#lib/discover/load';
  import { publicQuery } from '#lib/discover/scene';
  import { type CameraTracks, clampTracks } from '#lib/domain/cameraPath';
  import { decodeScene, encodeScene, resolveTerrain, type SceneConfig } from '#lib/domain/scene';
  import { positionAt } from '#lib/domain/timeline';
  import { designs } from '#lib/gliders/designs.svelte';
  import { m } from '#lib/paraglide/messages';
  import { History, historyKey } from '#lib/state/history.svelte';
  import { measure } from '#lib/state/measure.svelte';
  import { StudioState } from '#lib/state/studio.svelte';
  import { LAYOUT_LIMITS as L } from '#lib/state/studioLayout';
  import { studioLayout } from '#lib/state/studioLayout.svelte';
  import { useNeed } from '#lib/state/useNeed.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { importFromUrls } from '#lib/storage/importFlights';
  import { importAndAdd } from '#lib/studio/addPilots';
  import { provideAnalysisService } from '#lib/studio/analysisService.svelte';
  import { DOCK_LABELS, DOCKS } from '#lib/studio/panels';
  import { panelById, pluginPanelId } from '#lib/studio/registry.svelte';
  import { provideStudioService, provideStudioState } from '#lib/studio/studioService.svelte';
  import { MAX_STUDIO_FLIGHTS, syncClient } from '#lib/sync/client.svelte';
  import { trackFiles } from '#lib/ui/trackFiles';

  const studio = new StudioState();
  // The chart and the airspace panel read the violations of the selected flight from here.
  $effect(() => {
    airspaceChecks.studio = studio;
    return () => (airspaceChecks.studio = null);
  });
  // The violation check needs openAIP features and ground heights even when the 3D view and the chart are closed.
  useAirspaces(() => studio);
  useNeed(
    () => studio,
    'ground',
    () => (airspacePrefs.show && !!airspacePrefs.key) || openAirFiles.visibleFeatures.length > 0
  );
  // The AGL colour mode needs ground heights.
  useNeed(
    () => studio,
    'ground',
    () => studio.colorBy === 'agl'
  );
  // Scoring follows the XC switch, not whether the panel is open.
  useNeed(
    () => studio,
    'xc',
    () => xcPrefs.enabled
  );
  // One undo history for the scene settings, camera keys, league, export range, layout and selected pilot.
  const history = new History(
    () =>
      $state.snapshot({
        camera: studio.camera,
        colorBy: studio.colorBy,
        layout: studio.layout,
        basemap: studio.basemap,
        terrain: studio.terrain,
        syncMode: studio.syncMode,
        nudges: studio.nudges,
        thermalFilter: studio.thermalFilter,
        trackStyle: studio.trackStyle,
        trackWidth: studio.trackWidth,
        smoothTrack: studio.smoothTrack,
        colorOverrides: studio.colorOverrides,
        exaggeration: studio.exaggeration,
        lighting: studio.lighting,
        labels: studio.labels,
        league: xcPrefs.league,
        cameraTracks: studio.cameraTracks,
        exportIn: studio.exportIn,
        exportOut: studio.exportOut,
        panels: studioLayout.value,
        selectedId: studio.selectedId
      }),
    (s) => {
      studio.camera = s.camera;
      studio.colorBy = s.colorBy;
      studio.layout = s.layout;
      studio.basemap = s.basemap;
      studio.terrain = s.terrain;
      studio.trackStyle = s.trackStyle;
      studio.trackWidth = s.trackWidth;
      studio.smoothTrack = s.smoothTrack;
      studio.exaggeration = s.exaggeration;
      studio.lighting = s.lighting;
      studio.labels = s.labels;
      studio.exportIn = s.exportIn;
      studio.exportOut = s.exportOut;
      studio.selectedId = s.selectedId;
      if (s.syncMode !== studio.syncMode || JSON.stringify(s.nudges) !== JSON.stringify(studio.nudges)) {
        studio.restoreSync(s.syncMode, s.nudges);
      }

      if (JSON.stringify(s.thermalFilter) !== JSON.stringify(studio.thermalFilter)) {
        studio.setThermalFilter(s.thermalFilter);
      }

      for (const id of new Set([...Object.keys(s.colorOverrides), ...Object.keys(studio.colorOverrides)])) {
        if (s.colorOverrides[id] !== studio.colorOverrides[id]) studio.setPilotColor(id, s.colorOverrides[id] ?? null);
      }

      if (s.league !== xcPrefs.league) studio.setLeague(s.league);
      studio.restoreCameraTracks(s.cameraTracks);
      studioLayout.restore(s.panels);
    }
  );
  $effect(() => {
    if (loaded) history.track();
  });
  let error = $state('');
  // No flight was asked for, so the page is a start point rather than a failure.
  let empty = $state(false);
  let loaded = $state(false);
  const steps = $state<string[]>([m.studio_step_read_flights(), m.studio_step_thermals(), m.studio_step_camera()]);
  let step = $state(0);
  // Analysis runs synchronously, so let the browser paint the loader before each heavy step.
  let viewsWidth = $state(1);
  const layout = $derived(studioLayout.value);
  const watched = $derived(
    [...layout.docks.left, ...layout.docks.right, ...layout.docks.bottom].flatMap((id) => {
      const p = panelById(id);
      return p?.watches ? p : [];
    })
  );
  const docked = (d: 'left' | 'right' | 'bottom') => layout.docks[d].length > 0;
  // Set for a flight opened from the club. It is never saved and the URL keeps pointing at the server copy.
  const clubId = page.url.searchParams.get('club');
  const clubKeys = page.url.searchParams.getAll('key');
  const capped = clubKeys.length > MAX_STUDIO_FLIGHTS;
  const clubQuery = clubId ? new URLSearchParams([['club', clubId], ...clubKeys.map((k) => ['key', k])]) : null;
  // Set for public flights and scenes. They load without an account and are never saved.
  const publicIds = page.url.searchParams.getAll('public');
  const sceneId = page.url.searchParams.get('scene');
  const server = page.url.searchParams.get('server');
  const publicExtra = sceneId
    ? publicQuery({ scene: sceneId }, server)
    : publicIds.length
      ? publicQuery({ flights: publicIds }, server)
      : '';
  const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

  onMount(async () => {
    let scene = decodeScene(page.url.searchParams);
    const apply = (scene: SceneConfig) => {
      studio.camera = scene.camera;
      studio.colorBy = scene.colorBy;
      studio.layout = scene.layout;
      studio.trackStyle = scene.trackStyle;
      studio.trackWidth = scene.trackWidth;
      studio.smoothTrack = scene.smoothTrack;
      studio.exaggeration = scene.exaggeration;
      studio.lighting = scene.lighting;
      studio.labels = scene.labels;
      studio.basemap = scene.basemap;
    };

    apply(scene);
    const n = scene.flightIds.length;
    steps[0] = n === 1 ? m.studio_step_read_one() : m.studio_step_read_many({ count: n });
    const { cesiumIonToken } = await loadRuntimeConfig();
    studio.ionAvailable = !!cesiumIonToken;
    studio.terrain = resolveTerrain(scene.terrain, studio.ionAvailable);

    let flights: Flight[];
    let publicCamera: CameraTracks | undefined;
    if (!clubId && !publicIds.length && !sceneId && !scene.flightIds.length && !page.url.searchParams.has('track')) {
      empty = true;
      return;
    }

    if (clubId && clubKeys.length) {
      studio.readOnly = true;
      await syncClient.init();
      if (!syncClient.hasClub) {
        error = m.club_studio_signin();
        return;
      }

      try {
        const found = await syncClient.clubFlights(clubId, clubKeys);
        flights = found.flights;
        for (const e of found.entries) designs.watchOwner(e.key, e.owner);

        const role = syncClient.clubs.find((c) => c.id === clubId)?.role ?? 'member';
        studio.club = { id: clubId, role, entries: found.entries };
      } catch (err) {
        console.error('Could not load club flight', err);
        error = m.club_studio_not_found();
        return;
      }
    } else if (sceneId || publicIds.length) {
      studio.readOnly = true;
      try {
        const api = await discoverSource(server);
        if (sceneId) {
          const found = await loadPublicScene(api, sceneId);
          scene = found.config;
          apply(scene);
          studio.terrain = resolveTerrain(scene.terrain, studio.ionAvailable);
          publicCamera = found.camera;
          flights = found.flights;
        } else {
          flights = await loadPublicFlights(api, publicIds);
        }
      } catch (err) {
        console.error('Could not load public flights', err);
        error = m.discover_not_found();
        return;
      }
    } else {
      // Shared links carry ?track=<url>. The scene URL written below replaces them, so a reload does not fetch again.
      const fetched = await importFromUrls(page.url.searchParams.getAll('track'));
      dropErrors = fetched.errors;
      flights = await loadFlights([...new Set([...scene.flightIds, ...fetched.ids])]);
    }

    if (!flights.length) {
      error = dropErrors.length ? dropErrors.join(' ') : m.studio_none_found();
      return;
    }

    step = 1;
    await paint();
    studio.setFlights(flights, {
      syncMode: scene.sync,
      nudges: scene.nudges,
      thermalFilter: scene.thermalFilter,
      colors: scene.colors
    });
    step = 2;
    if (publicCamera) studio.restoreCameraTracks(clampTracks(publicCamera, studio.start, studio.end));
    else if (!clubId && !studio.readOnly) await studio.loadCameraTracks();
    // Flights from different days need aligning, so open the timeline first.
    if (studio.multiDay) studioLayout.setTab(pluginPanelId('updraft/timeline'), false);
    history.reset();
    loaded = true;
  });

  // Plugins read the studio through this service while the page is open.
  const unprovide = provideStudioService(studio);
  const unprovideState = provideStudioState(studio);
  const unprovideAnalysis = provideAnalysisService(studio);
  onDestroy(() => {
    unprovide();
    unprovideAnalysis();
    measure.clear();
    measure.toggle(false);
    unprovideState();
    studio.destroy();
  });

  // Dropping track files anywhere adds them as pilots. Counted because enter and leave fire for every child.
  let dragDepth = $state(0);
  let importing = $state(false);
  let dropErrors = $state<string[]>([]);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

  function onDragEnter(e: DragEvent) {
    if (!loaded || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
  }

  function onDragOver(e: DragEvent) {
    // Without this the browser does not offer a drop.
    if (loaded && hasFiles(e)) e.preventDefault();
  }

  function onDragLeave(e: DragEvent) {
    if (hasFiles(e)) dragDepth = Math.max(0, dragDepth - 1);
  }

  async function onDrop(e: DragEvent) {
    if (!loaded || !hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    const files = trackFiles(e.dataTransfer?.files);
    if (!files.length) return;
    importing = true;
    try {
      dropErrors = await importAndAdd(studio, files);
    } catch (err) {
      dropErrors = [err instanceof Error ? err.message : String(err)];
    } finally {
      importing = false;
    }
  }

  // Keep the URL in sync so a reload (and later a share link) restores the view.
  $effect(() => {
    if (!loaded) return;
    const query = encodeScene(studio.sceneConfig);
    const extra = clubQuery && clubKeys.length ? clubQuery.toString() : publicExtra;
    void goto(`?${query}${extra ? `&${extra}` : ''}`, {
      shallow: true,
      replace: true,
      reset: false
    });
  });

  /** The selected pilot at the playhead, with the aligned altitude. */
  function pilotNow() {
    const sel = studio.selected;
    if (!sel) return null;
    const p = positionAt(sel.flight.fixes, studio.time);
    return { lat: p.lat, lon: p.lon, alt: p.alt + sel.altOffset };
  }

  function onKey(e: KeyboardEvent) {
    if (loaded && historyKey(e, history)) return;
    if (loaded && measure.key(e, pilotNow)) return e.preventDefault();
    if (!loaded || (e.target as HTMLElement).closest('input, select, textarea')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      studio.toggle();
    } else if (e.code === 'ArrowRight') studio.seek(studio.time + 30_000);
    else if (e.code === 'ArrowLeft') studio.seek(studio.time - 30_000);
  }
</script>

<svelte:head>
  <title>{m.studio_title()}</title>
</svelte:head>

<svelte:window
  onkeydown={onKey}
  ondragenter={onDragEnter}
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
/>

{#if error || empty}
  <div class="page">
    <aside class="rail"><NavRail view="studio" /></aside>
    <header class="top">{@render stateBar()}</header>
    <div class="drawer-slot">
      <SideDrawer label={m.home_tools()} bar={stateBar}>
        <div class="phone-rail"><NavRail view="studio" /></div>
      </SideDrawer>
    </div>
    <main class="state">
      <h1>{empty ? m.studio_empty_title() : m.studio_error_title()}</h1>
      <p>{empty ? m.studio_empty_hint() : error}</p>
      <a class="button" href="/">{m.studio_go_logbook()}</a>
    </main>
  </div>
{:else if loaded}
  <div
    class="app"
    data-layout={studio.layout}
    style:--outliner="{docked('left') && layout.open.left ? layout.sizes.left : 0}px"
    style:--side="{docked('right') && layout.open.right ? layout.sizes.right : 0}px"
    style:--chart="{layout.sizes.bottom}px"
    style:--split="{layout.sizes.split * 100}%"
  >
    <!-- Below 800px the drawer bar shows the same toolbar next to its menu button. -->
    <header><Toolbar {studio} {history} /></header>

    <SideDrawer label={m.home_tools()} bar={toolbar} inertTarget={() => document.querySelector('.app > .views')}>
      <NavRail view="studio" />
    </SideDrawer>

    <Dock dock="left" {studio} ids={layout.docks.left} />

    {#if docked('left')}
      <div class="outliner-handle">
        <Splitter
          label={m.studio_outliner()}
          axis="x"
          value={layout.sizes.left}
          min={L.left.min}
          max={L.left.max}
          open={layout.open.left}
          onchange={(v) => studioLayout.resize('left', v)}
          onreset={() => studioLayout.reset('left')}
          ontoggle={() => studioLayout.toggleDock('left')}
        />
      </div>
    {/if}

    <div class="views panel" bind:clientWidth={viewsWidth} bind:this={studio.viewsEl}>
      {#if studio.layout !== '2d'}
        <div class="view3d">
          <CesiumView {studio} />
          <TrackLegend {studio} />
        </div>
      {/if}
      {#if studio.layout === 'split'}
        <div class="split-handle">
          <Splitter
            label={m.studio_split_label()}
            axis="x"
            value={layout.sizes.split}
            min={L.split.min}
            max={L.split.max}
            scale={1 / viewsWidth}
            onchange={(v) => studioLayout.resize('split', v)}
            onreset={() => studioLayout.reset('split')}
          />
        </div>
      {/if}
      {#if studio.layout !== '3d'}
        <div class="view2d">
          <MiniMap {studio} follow={studio.layout === '2d'} />
          <TrackLegend {studio} />
        </div>
      {/if}
      {#if measure.active}<MeasureCard pilot={pilotNow} />{/if}
      <!-- Docks without a visible panel are not rendered, so a drag offers a strip for each of them. -->
      {#if drag.id}
        {#each DOCKS.filter((d) => !docked(d) || !layout.open[d]) as d (d)}
          <div class="zone" data-dock={d} data-over={drag.dock === d ? '' : undefined}>
            {m.dock_drop_here({ dock: DOCK_LABELS[d]() })}
          </div>
        {/each}
      {/if}
    </div>

    {#if docked('right')}
      <div class="side-handle">
        <Splitter
          label={m.studio_side_panel()}
          axis="x"
          sign={-1}
          value={layout.sizes.right}
          min={L.right.min}
          max={L.right.max}
          open={layout.open.right}
          onchange={(v) => studioLayout.resize('right', v)}
          onreset={() => studioLayout.reset('right')}
          ontoggle={() => studioLayout.toggleDock('right')}
        />
      </div>
    {/if}

    <Dock dock="right" {studio} ids={layout.docks.right} />

    {#if docked('bottom')}
      <div class="footer-handle">
        <Splitter
          label={m.studio_bottom_panel()}
          axis="y"
          sign={-1}
          value={layout.sizes.bottom}
          min={L.bottom.min}
          max={L.bottom.max}
          open={layout.open.bottom}
          onchange={(v) => studioLayout.resize('bottom', v)}
          onreset={() => studioLayout.reset('bottom')}
          ontoggle={() => studioLayout.toggleDock('bottom')}
        />
      </div>
    {/if}

    <footer class="panel">
      <Dock dock="bottom" {studio} ids={layout.docks.bottom}>
        {#snippet lead()}<PlayerBar {studio} />{/snippet}
      </Dock>
    </footer>

    <p class="visually-hidden" role="status">{panelStatus.text}</p>

    {#if dragDepth > 0}
      <div class="drop-overlay" aria-hidden="true">{m.studio_drop_overlay()}</div>
    {/if}

    {#if importing || dropErrors.length || capped}
      <div class="notice" role={dropErrors.length ? 'alert' : 'status'}>
        {#if capped}
          <p>{m.club_studio_capped({ shown: MAX_STUDIO_FLIGHTS, total: clubKeys.length })}</p>
        {/if}
        {#if importing}
          <p>{m.drop_processing()}</p>
        {/if}
        {#each dropErrors as e (e)}<p class="err">{e}</p>{/each}
        {#if dropErrors.length}
          <button type="button" onclick={() => (dropErrors = [])}>{m.common_close()}</button>
        {/if}
      </div>
    {/if}
  </div>
{:else}
  <LoadScreen {steps} {step} />
{/if}

{#snippet stateBar()}
  <TopBar title={m.home_studio_title()} compact />
{/snippet}

{#each watched as panel (panel.id)}<PanelWatch {panel} {studio} />{/each}

{#snippet toolbar()}
  <Toolbar {studio} {history} />
{/snippet}

<style>
  /* Editor layout: outliner | viewport | inspector over a full-width timeline. Splitters are the gutters. */
  .app {
    display: grid;
    grid-template-columns: auto var(--outliner) auto minmax(0, 1fr) auto var(--side);
    grid-template-rows: auto minmax(0, 1fr) auto auto;
    grid-template-areas:
      'rail header header header header header'
      'rail outliner ohandle views vhandle aside'
      'rail fhandle fhandle fhandle fhandle fhandle'
      'rail footer footer footer footer footer';
    height: 100vh;
    height: 100dvh;
    padding: 0 var(--space-2) var(--space-2) 0;
  }
  .app > :global(.drawer) {
    grid-area: rail;
  }
  @media (min-width: 801px) {
    .app > :global(.drawer) {
      margin-right: var(--space-2);
    }
  }
  .app > :global(.bar) {
    grid-area: header;
  }
  .panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }
  header {
    grid-area: header;
  }
  .views {
    grid-area: views;
    position: relative;
    display: flex;
    min-height: 0;
  }
  .view3d,
  .view2d {
    flex: 1;
    min-width: 0;
    position: relative;
  }
  .app[data-layout='split'] .view3d {
    flex: 0 0 var(--split);
  }
  .split-handle,
  .outliner-handle,
  .side-handle,
  .footer-handle {
    display: flex;
  }
  .outliner-handle {
    grid-area: ohandle;
  }
  .side-handle {
    grid-area: vhandle;
  }
  .footer-handle {
    grid-area: fhandle;
    flex-direction: column;
  }
  .split-handle > :global(*),
  .outliner-handle > :global(*),
  .side-handle > :global(*) {
    flex: 1;
  }
  /* flex: 1 would ignore the 6px height of the y splitter in this column, so keep its size. */
  .footer-handle > :global(*) {
    flex: none;
  }
  footer {
    grid-area: footer;
  }
  /* Shown while files are dragged over the page. Clicks pass through, so the drag events keep their targets. */
  .drop-overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    place-items: center;
    pointer-events: none;
    font-size: 22px;
    font-weight: 600;
    background: color-mix(in srgb, var(--primary) 22%, transparent);
    border: 3px dashed var(--primary-hi);
  }
  .notice {
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 40;
    display: grid;
    gap: var(--space-2);
    max-width: min(420px, calc(100vw - 32px));
    padding: var(--space-3) var(--space-3);
    font-size: var(--text-md);
    background: var(--surface);
    border: 1px solid var(--border-hi);
    border-radius: var(--radius-lg);
  }
  .notice p {
    margin: 0;
  }
  .notice .err {
    color: var(--danger);
  }
  /* Drop zones of empty docks, shown only while a panel is dragged. */
  .zone {
    position: absolute;
    z-index: 20;
    display: grid;
    place-items: center;
    padding: var(--space-1);
    font-size: var(--text-sm);
    font-weight: 500;
    text-align: center;
    color: var(--text);
    background: color-mix(in srgb, var(--drop-marker-color, var(--primary)) 18%, var(--surface));
    border: 2px dashed var(--drop-marker-color, var(--primary));
  }
  .zone[data-over] {
    background: color-mix(in srgb, var(--drop-marker-color, var(--primary)) 45%, var(--surface));
    border-style: solid;
  }
  .zone[data-dock='left'],
  .zone[data-dock='right'] {
    top: 0;
    bottom: 0;
    width: 48px;
    writing-mode: vertical-rl;
  }
  .zone[data-dock='left'] {
    left: 0;
  }
  .zone[data-dock='right'] {
    right: 0;
  }
  .zone[data-dock='bottom'] {
    left: 0;
    right: 0;
    bottom: 0;
    height: 48px;
  }
  @media (forced-colors: active) {
    .zone {
      border-color: Highlight;
    }
    .zone[data-over] {
      background: Highlight;
      color: HighlightText;
    }
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* Only the moving panels animate when a move is wrapped in a view transition. */
  :global(::view-transition-old(root)),
  :global(::view-transition-new(root)) {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    :global(::view-transition-group(*)),
    :global(::view-transition-old(*)),
    :global(::view-transition-new(*)) {
      animation: none;
    }
  }
  /* Empty and error states: the shared rail and top bar around a short message. */
  .page {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    height: 100dvh;
  }
  .rail {
    grid-area: 1 / 1 / -1 / 2;
    overflow-y: auto;
    border-right: 1px solid var(--border);
  }
  .top {
    grid-area: 1 / 2;
    border-bottom: 1px solid var(--border);
  }
  /* The wide rail is the aside above, so the drawer only exists on a phone. */
  .drawer-slot,
  .phone-rail {
    display: none;
  }
  .state {
    grid-area: 2 / 2;
    display: grid;
    align-content: center;
    justify-items: start;
    gap: var(--space-3);
    width: min(32rem, 100%);
    box-sizing: border-box;
    margin: 0 auto;
    padding: var(--space-5) var(--space-4);
  }
  .state h1,
  .state p {
    margin: 0;
  }
  .state p {
    color: var(--muted);
  }
  .state .button {
    display: inline-flex;
    align-items: center;
    min-height: 2.5rem;
    padding: 0 var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--btn);
    color: var(--text);
    text-decoration: none;
  }
  .state .button:hover {
    background: var(--btn-hi);
  }

  @media (max-width: 800px) {
    .page {
      grid-template-columns: minmax(0, 1fr);
    }
    .state {
      grid-area: 2 / 1;
    }
    .rail,
    .top {
      display: none;
    }
    .drawer-slot {
      display: contents;
    }
    .phone-rail {
      display: block;
      border-bottom: 1px solid var(--border);
    }
    .app {
      grid-template-columns: 1fr;
      grid-template-rows: auto 55vh auto auto auto;
      grid-template-areas: 'header' 'views' 'footer' 'outliner' 'aside';
      row-gap: var(--space-2);
      height: auto;
      padding-left: var(--space-2);
    }
    header {
      display: none;
    }
    .app[data-layout='split'] .views {
      flex-direction: column;
    }
    .app[data-layout='split'] .view3d {
      flex: 1;
    }
    .app[data-layout='split'] .view2d {
      border-top: 2px solid var(--border);
    }
    /* Stacked phone layout: panels flow, no resizing. */
    .split-handle,
    .outliner-handle,
    .side-handle,
    .footer-handle {
      display: none;
    }
  }
</style>
