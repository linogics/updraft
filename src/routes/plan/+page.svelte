<script lang="ts">
  import type { LatLon } from '@linogics/updraft-analysis/domain/geo';
  import { MAX_ROUTE_POINTS, type TaskPoint } from '@linogics/updraft-analysis/task/model';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { beforeNavigate, replaceState } from '$app/navigation';

  import HistoryButtons from '#lib/components/HistoryButtons.svelte';
  import MeasureButton from '#lib/components/measure/MeasureButton.svelte';
  import MeasureCard from '#lib/components/measure/MeasureCard.svelte';
  import NavRail from '#lib/components/NavRail.svelte';
  import PanelColumn from '#lib/components/panels/PanelColumn.svelte';
  import HikeFlyPanel from '#lib/components/plan/HikeFlyPanel.svelte';
  import LegsPanel from '#lib/components/plan/LegsPanel.svelte';
  import PlanDataPanel from '#lib/components/plan/PlanDataPanel.svelte';
  import PlanPanelsMenu from '#lib/components/plan/PlanPanelsMenu.svelte';
  import PlanMap from '#lib/components/PlanMap.svelte';
  import SideDrawer from '#lib/components/SideDrawer.svelte';
  import Splitter from '#lib/components/Splitter.svelte';
  import AddPluginDialog from '#lib/components/studio/AddPluginDialog.svelte';
  import { announce, panelStatus } from '#lib/components/studio/panelActions.svelte';
  import PanelHost from '#lib/components/studio/PanelHost.svelte';
  import PanelWatch from '#lib/components/studio/PanelWatch.svelte';
  import TopBar from '#lib/components/TopBar.svelte';
  import {
    decodeRoute,
    decodeTask,
    decodeWalk,
    DEFAULT_SPEED,
    densify,
    encodeRoute,
    encodeTask,
    encodeWalk
  } from '#lib/domain/route';
  import { BASEMAP_IDS, type BasemapId } from '#lib/domain/scene';
  import { insertPoint, keepWalk, removePoint, walkSeconds, withWalk } from '#lib/domain/walk';
  import { BASEMAPS } from '#lib/map/basemaps';
  import { computeReach } from '#lib/map/reach';
  import { m } from '#lib/paraglide/messages';
  import { provideGlideService } from '#lib/plan/glideService.svelte';
  import { MapLayers, provideMapService } from '#lib/plan/mapService.svelte';
  import { providePlanService, providePlanState } from '#lib/plan/planService.svelte';
  import { providePlansService } from '#lib/plan/plansService.svelte';
  import { planRegistry } from '#lib/plan/registry.svelte';
  import { savedPlans } from '#lib/plan/savedPlans.svelte';
  import { importXctsk } from '#lib/plan/taskImport';
  import { passIndex } from '#lib/planner/hikeFly';
  import { walkLeg } from '#lib/planner/paths';
  import type { PluginEntry } from '#lib/plugins/entries';
  import { glide } from '#lib/state/glide.svelte';
  import { HikeFlyState } from '#lib/state/hikeFly.svelte';
  import { History, historyKey } from '#lib/state/history.svelte';
  import { measure } from '#lib/state/measure.svelte';
  import { PlanState } from '#lib/state/plan.svelte';
  import { HIKEFLY_PANEL, LEGS_PANEL, PLANDATA_PANEL, planLayout } from '#lib/state/planLayout.svelte';
  import { PLAN_SIDEBAR, planSidebar } from '#lib/state/planSidebar.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { walkPrefs } from '#lib/state/walkPrefs.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import type { PluginHostEnv } from '#lib/studio/pluginContext.svelte';
  import { pluginEntry, pluginPanelId } from '#lib/studio/registry.svelte';
  import { syncClient } from '#lib/sync/client.svelte';
  import { flash, scrollToPanel } from '#lib/ui/attention';
  import { formatDuration } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';
  import { scoreFlight } from '#lib/xc/score';

  const plan = new PlanState();
  const trip = new HikeFlyState();
  // One undo history for the route, the panel layout and the sidebar.
  const history = new History(
    () =>
      $state.snapshot({
        points: plan.points,
        task: plan.task,
        panels: planLayout.value,
        sidebar: { width: planSidebar.width, open: planSidebar.open }
      }),
    (s) => {
      plan.points = s.points;
      plan.task = s.task;
      plan.selected = null;
      planLayout.restore(s.panels);
      planSidebar.restore(s.sidebar);
    }
  );
  $effect(() => {
    if (mounted) history.track();
  });
  // Opening or closing a saved plan starts a new history.
  $effect(() => {
    void plan.openId;
    untrack(() => history.reset());
  });
  let basemap = $state<BasemapId>('topo');
  let mounted = $state(false);
  let copied = $state(false);
  let mapEl: HTMLElement | undefined;
  let addPlugin: AddPluginDialog;
  let opener: HTMLElement | undefined;

  async function onadded(e: PluginEntry) {
    flash(opener);
    announce(m.plugin_added({ name: e.name }));
    if (e.kind !== 'studio' || !e.hosts?.includes('plan')) return;
    const id = pluginPanelId(e.id);
    if (planLayout.value.collapsed.includes(id)) planLayout.toggleCollapsed(id);
    await scrollToPanel(id);
  }

  // Plugins read the route through these services while the page is open.
  const unprovide = providePlanService(plan, { commit });
  const unprovideState = providePlanState(plan);
  const unprovidePlans = providePlansService(plan, { commit });
  const mapLayers = new MapLayers();
  const unprovideMap = provideMapService(mapLayers);
  const unprovideGlide = provideGlideService();
  onDestroy(() => {
    unprovide();
    unprovideMap();
    unprovideGlide();
    measure.clear();
    measure.toggle(false);
    unprovidePlans();
    unprovideState();
  });

  const host: PluginHostEnv = {
    overlayParent: () => mapEl
  };

  // The map reads its initial view once on mount, so the URL must be parsed before it renders.
  onMount(async () => {
    void syncClient.init();
    const q = new URL(location.href).searchParams;
    await savedPlans.load();
    const saved = savedPlans.list.find((p) => p.id === q.get('plan'));
    if (saved) {
      savedPlans.open(plan, saved, { force: true });
    }

    // A route in the URL wins over the saved one, so unsaved edits survive a reload and stay dirty. An old link has no
    // `w`, then unchanged legs take their walk flag from the saved plan. An unchanged route keeps the saved points.
    const w = q.get('w');
    const same = saved && q.get('r') === encodeRoute(saved.points) && (w === null || w === encodeWalk(saved.points));
    if (q.has('r') && !same) {
      const points = decodeRoute(q.get('r'));
      plan.points = w === null ? keepWalk(points, saved?.points ?? []) : decodeWalk(points, w);
    }

    if (q.has('t')) plan.task = decodeTask(q.get('t'));
    const v = Number(q.get('v'));
    if (v > 0) plan.speed = v;
    savedPlans.openPending(plan);
    history.reset();
    mounted = true;
  });

  // Keeps the URL in step with the open plan and the route, also when a saved route replaces the current one.
  $effect(() => {
    void [plan.openId, plan.points, plan.task, plan.speed];
    if (mounted) untrack(syncUrl);
  });

  // The browser shows its own dialog for a reload or a closed tab.
  const onunload = (e: BeforeUnloadEvent) => plan.dirty && e.preventDefault();

  beforeNavigate((nav) => {
    if (nav.willUnload || !plan.dirty || nav.to?.url.pathname === nav.from?.url.pathname) return;
    if (!savedPlans.confirmDiscard(plan)) nav.cancel();
  });

  function commit(next: TaskPoint[]) {
    plan.commit(next);
    syncUrl();
  }

  function syncUrl() {
    // Local query builder, not reactive state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const q = new URLSearchParams();
    if (plan.openId) q.set('plan', plan.openId);
    if (plan.points.length) q.set('r', encodeRoute(plan.points));
    const w = encodeWalk(plan.points);
    // An empty `w` tells a reload that the walk legs of the saved plan are gone.
    if (w || savedPlans.list.some((p) => p.id === plan.openId && encodeWalk(p.points))) q.set('w', w);
    const t = encodeTask(plan.task);
    if (t) q.set('t', t);
    if (plan.speed !== DEFAULT_SPEED) q.set('v', String(plan.speed));
    void replaceState(q.size ? `?${q}` : location.pathname, {});
  }

  const add = (p: LatLon) => plan.points.length < MAX_ROUTE_POINTS && commit([...plan.points, p]);
  const move = (i: number, p: LatLon) => commit(plan.points.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const insert = (i: number, p: LatLon) =>
    plan.points.length < MAX_ROUTE_POINTS && commit(insertPoint(plan.points, i, p));
  const remove = () => plan.selected !== null && commit(removePoint(plan.points, plan.selected));
  /** Makes the search pass `p`, which was dragged off the drawn plan at `grab`. */
  function pass(grab: LatLon, p: LatLon) {
    const own = trip.own(plan.points);
    if (!trip.shown || own.length >= MAX_ROUTE_POINTS) return;
    commit(insertPoint(own, passIndex(own, trip.shown, grab), p));
    trip.asked++;
  }

  /** Marks the leg that ends at the selected point. Unlike `commit` it keeps the selection. */
  function toggleWalk() {
    const i = plan.selected;
    if (i) plan.points = plan.points.map((p, j) => (j === i ? withWalk(p, !p.walk) : p));
  }

  const mapCenter = () => (mapEl ? mapLayers.unproject({ x: mapEl.clientWidth / 2, y: mapEl.clientHeight / 2 }) : null);

  function onkey(e: KeyboardEvent) {
    if (mounted && historyKey(e, history)) return;
    if (mounted && measure.key(e, mapCenter)) return e.preventDefault();
    const t = e.target as HTMLElement;
    // The desktop sidebar is a closed popover, so only the open mobile drawer keeps the keys for its controls.
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      t.tagName !== 'INPUT' &&
      t.tagName !== 'SELECT' &&
      !document.querySelector('[popover]:popover-open')
    ) {
      e.preventDefault();
      remove();
    }
  }

  let dropError = $state('');

  async function ondrop(e: DragEvent) {
    const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.name.toLowerCase().endsWith('.xctsk'));
    if (!file) return;

    e.preventDefault();
    dropError = '';
    try {
      announce(m.task_drop({ n: await importXctsk(plan, file) }));
    } catch (err) {
      dropError = err instanceof Error ? err.message : String(err);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(location.href);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }

  const watched = $derived(
    planLayout.value.columns.main.flatMap((id) => {
      const p = planRegistry.byId.get(id);
      return p?.watches ? p : [];
    })
  );

  /** The trip search needs both the paths and the forecast of the server. */
  const tripUrl = $derived(syncClient.pathsApi() && syncClient.plannerApi() ? syncClient.config?.url : undefined);

  const panels = $derived([
    ...(tripUrl && trip.on ? [{ id: HIKEFLY_PANEL, title: () => m.hikefly_title(), body }] : []),
    ...planRegistry.list.map((p) => ({ id: p.id, title: p.title, removable: !!pluginEntry(p.id), body })),
    ...(plan.legs.length ? [{ id: LEGS_PANEL, title: () => m.plan_legs(), body }] : []),
    ...(syncClient.plannerApi() ? [{ id: PLANDATA_PANEL, title: () => m.plandata_title(), body }] : [])
  ]);

  let run = 0;
  $effect(() => {
    const route = plan.points;
    const league = xcPrefs.league;
    const id = ++run;
    plan.score = null;
    const active = xcPrefs.enabled && route.length > 1;
    plan.scoring = active;
    if (!active) return;
    const timer = setTimeout(() => {
      // Fake one-second timestamps and no altitude, only the geometry matters.
      const fixes = densify(route).map((p, i) => ({ t: i * 1000, lat: p.lat, lon: p.lon, alt: 0 }));
      void scoreFlight(fixes, league)
        .catch(() => null)
        .then((result) => {
          if (id !== run) return;
          plan.score = result;
          plan.scoring = false;
        });
    }, 400);
    return () => clearTimeout(timer);
  });

  let walkRun = 0;
  $effect(() => {
    const points = plan.points;
    const api = syncClient.pathsApi();
    const speeds = walkPrefs.speeds;
    const id = ++walkRun;
    if (!points.slice(1).some((p) => p.walk)) return;
    const timer = setTimeout(() => {
      void Promise.all(
        points.slice(1).map((p, i) => (p.walk ? walkLeg(api, points[i], p, speeds) : Promise.resolve(null)))
      )
        .catch(() => null)
        .then((legs) => {
          if (id === walkRun) plan.walkData = { points, legs };
        });
    }, 300);
    return () => clearTimeout(timer);
  });

  const walkFailed = $derived(plan.walkData?.points === plan.points && !plan.walkData.legs);
  const walkTimes = $derived(plan.walks?.map((w) => (w ? walkSeconds(w.distance, w.climb, walkPrefs.speeds) : 0)));
  const total = $derived(plan.legs.reduce((sum, d, i) => sum + (plan.walks?.[i]?.distance ?? d), 0));
  /** Flown legs at the planned speed plus walk legs at the walking speeds. Null when one of them is unknown. */
  const duration = $derived.by(() => {
    const walked = plan.points.slice(1).map((p) => !!p.walk);
    const flown = plan.legs.reduce((sum, d, i) => (walked[i] ? sum : sum + d), 0);
    if (!plan.total || (flown && !(plan.speed > 0))) return null;
    if (walked.includes(true) && !walkTimes) return null;
    const walk = walkTimes?.reduce((a, b) => a + b, 0) ?? 0;
    return (flown ? (flown / 1000 / plan.speed) * 3600 : 0) + (walked.includes(true) ? walk : 0);
  });

  let reachRun = 0;
  $effect(() => {
    const { start, polar } = glide;
    const { altitude, ...params } = glide.inputs;
    const id = ++reachRun;
    if (!start) {
      glide.reach = null;
      glide.ground = null;
      return;
    }

    const timer = setTimeout(() => {
      void computeReach(start, altitude, params, polar)
        .then((r) => {
          if (id !== reachRun) return;
          glide.reach = r.polygon;
          glide.ground = r.ground;
        })
        .catch(() => {
          if (id !== reachRun) return;
          glide.reach = null;
          glide.ground = null;
        });
    }, 400);
    return () => clearTimeout(timer);
  });
</script>

<svelte:head>
  <title>{m.plan_title()}</title>
</svelte:head>

<svelte:window
  onkeydown={onkey}
  onbeforeunload={onunload}
  ondragover={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
  {ondrop}
/>

<div class="page" style:--sidebar="{planSidebar.open ? planSidebar.width : 0}px">
  <aside class="rail"><NavRail view="plan" /></aside>

  <!-- Below 800px the drawer bar shows the same top bar next to its menu button. -->
  <header class="top">{@render topbar()}</header>

  <div class="sidebar" class:closed={!planSidebar.open}>
    <SideDrawer label={m.plan_title()} bar={topbar}>
      <!-- Below 800px the rail has no column, so it opens in this drawer. -->
      <div class="phone-rail"><NavRail view="plan" /></div>
      <div class="side">
        {#if tripUrl}
          <fieldset class="mode">
            <legend>{m.hikefly_mode()}</legend>
            <label><input type="radio" name="mode" value={false} bind:group={trip.on} /> {m.hikefly_fly()}</label>
            <label><input type="radio" name="mode" value={true} bind:group={trip.on} /> {m.hikefly_title()}</label>
          </fieldset>
        {/if}

        <p class="hint">{m.plan_hint()}</p>

        <label>
          {m.plan_base_map()}
          <select bind:value={basemap}>
            {#each BASEMAP_IDS as id (id)}<option value={id}>{BASEMAPS[id].label()}</option>{/each}
          </select>
        </label>

        <label class="inline">
          {m.plan_speed()}
          <input type="number" min="1" max="300" bind:value={plan.speed} onchange={syncUrl} />
        </label>

        <div class="readout">
          <span class="big">{formatDistance(total, unitPrefs.units)}</span>
          <span class="unit">{m.plan_total_distance()}</span>
        </div>

        <div class="readout">
          <span class="big">{duration === null ? '–' : formatDuration(duration)}</span>
          <span class="unit">{m.plan_estimated_time()}</span>
        </div>

        <PanelColumn
          layout={planLayout}
          column="main"
          label={m.panels_menu()}
          labels={{ main: m.panels_menu() }}
          {panels}
        />
        <p class="sr" role="status">{panelStatus.text}</p>
        {#if dropError}<p class="drop-error" role="alert">{dropError}</p>{/if}
      </div>
    </SideDrawer>
  </div>

  <div class="handle">
    <Splitter
      label={m.plan_sidebar()}
      axis="x"
      value={planSidebar.width}
      min={PLAN_SIDEBAR.min}
      max={PLAN_SIDEBAR.max}
      open={planSidebar.open}
      onchange={(v) => planSidebar.resize(v)}
      onreset={() => planSidebar.reset()}
      ontoggle={() => planSidebar.toggle()}
    />
  </div>

  <main class="mapbox" bind:this={mapEl}>
    <h1 class="sr">{m.home_planner_title()}</h1>
    {#if mounted}
      <PlanMap
        points={plan.points}
        paths={plan.pathPoints}
        selected={plan.selected}
        {basemap}
        layers={mapLayers}
        onadd={add}
        onmove={move}
        ondraft={(r) => (plan.drag = r)}
        oninsert={insert}
        onselect={(i) => {
          plan.selected = i;
          if (i !== null) plan.picks++;
        }}
        trip={trip.shown}
        onpass={pass}
        reach={glide.reach}
        start={glide.start}
        armed={glide.armed}
        onstart={(p) => {
          glide.start = p;
          glide.armed = false;
        }}
      />
      {#if measure.active}<MeasureCard />{/if}
    {/if}
  </main>
</div>

<AddPluginDialog bind:this={addPlugin} kinds={['studio', 'xc-planner']} {onadded} />

{#snippet topbar()}
  <TopBar title={m.home_planner_title()}>
    {#snippet center()}
      <div class="row">
        <button onclick={remove} disabled={plan.selected === null}>{m.plan_remove_point()}</button>
        <button onclick={toggleWalk} disabled={!plan.selected} aria-pressed={!!plan.points[plan.selected ?? 0]?.walk}>
          {m.plan_walk_here()}
        </button>
        <button onclick={() => commit([])} disabled={!plan.points.length}>{m.common_clear()}</button>
        <button onclick={copy} disabled={!plan.points.length}>{copied ? m.plan_copied() : m.plan_copy_link()}</button>
      </div>
    {/snippet}
    {#snippet actions()}
      <MeasureButton />
      <HistoryButtons {history} />
      <PlanPanelsMenu
        onadd={(el) => {
          opener = el;
          addPlugin.open();
        }}
      />
    {/snippet}
  </TopBar>
{/snippet}

{#snippet body(id: string)}
  {#if id === HIKEFLY_PANEL}
    {#if tripUrl}<HikeFlyPanel {plan} {commit} {trip} url={tripUrl} />{/if}
  {:else if id === LEGS_PANEL}
    <LegsPanel {plan} times={walkTimes} failed={walkFailed} paths={!!syncClient.pathsApi()} />
  {:else if id === PLANDATA_PANEL}
    {@const api = syncClient.plannerApi()}
    {#if api}<PlanDataPanel {plan} {commit} layers={mapLayers} {api} />{/if}
  {:else}
    {@const panel = planRegistry.byId.get(id)}
    {#if panel}<PanelHost {panel} {host} />{/if}
  {/if}
{/snippet}

{#each watched as panel (panel.id)}<PanelWatch {panel} {host} />{/each}

<style>
  .page {
    display: grid;
    grid-template-columns: auto var(--sidebar) auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    height: 100dvh;
  }
  .rail {
    grid-row: 1 / -1;
    grid-column: 1;
    overflow-y: auto;
    border-right: 1px solid var(--border);
  }
  .phone-rail {
    display: none;
  }
  .top {
    grid-row: 1;
    grid-column: 2 / -1;
    border-bottom: 1px solid var(--border);
  }
  .sidebar {
    grid-row: 2;
    min-width: 0;
    overflow: hidden;
  }
  /* A folded sidebar leaves the tab order and the accessibility tree. */
  .sidebar.closed {
    visibility: hidden;
  }
  /* The drawer is as tall as the viewport by default, here it only fills the row under the top bar. */
  @media (min-width: 801px) {
    .sidebar :global(.drawer) {
      height: 100%;
    }
  }
  .handle {
    grid-row: 2;
    display: flex;
  }
  .handle > :global(*) {
    flex: 1;
  }
  .mapbox {
    grid-row: 2;
    position: relative;
    min-height: 0;
    min-width: 0;
  }
  .side {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-1) var(--space-4) var(--space-5);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .drop-error {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-md);
  }
  .hint,
  .unit {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-md);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  .mode {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }
  .mode label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  /* Back to the size of the shared styles, not the field width below. */
  .mode input {
    width: revert-layer;
  }
  label.inline {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  input {
    width: 90px;
  }
  select {
    min-width: 120px;
  }
  .readout {
    display: grid;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--bg);
  }
  .big {
    font: 500 28px/1 var(--display);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 800px) {
    .page {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    /* The drawer takes over below this width, so there is no resizing. */
    .sidebar,
    .sidebar.closed {
      display: contents;
      visibility: visible;
    }
    .handle,
    .rail,
    .top {
      display: none;
    }
    .phone-rail {
      display: block;
      border-bottom: 1px solid var(--border);
    }
    .sidebar,
    .handle,
    .mapbox {
      grid-row: auto;
    }
  }
</style>
