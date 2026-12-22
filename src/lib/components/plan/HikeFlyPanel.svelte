<script lang="ts">
  import type { TaskPoint } from '@linogics/updraft-analysis/task/model';
  import { MAX_ROUTE_POINTS } from '@linogics/updraft-analysis/task/model';
  import { onDestroy, untrack } from 'svelte';

  import { m } from '#lib/paraglide/messages';
  import { awakeOn, type Failure, type Outcome, routeOf, type Style, type TripPlan } from '#lib/planner/hikeFly';
  import { knownSites } from '#lib/planner/knownSites';
  import { TripWorker } from '#lib/planner/tripWorker';
  import { clockOf, dayOf, DEFAULT_POLAR, type PilotLevel } from '#lib/planner/xcZones';
  import { loadForecast } from '#lib/plugins/builtin/forecast/forecast';
  import { glide } from '#lib/state/glide.svelte';
  import type { HikeFlyState } from '#lib/state/hikeFly.svelte';
  import type { PlanState } from '#lib/state/plan.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { walkPrefs } from '#lib/state/walkPrefs.svelte';
  import { formatDuration } from '#lib/ui/format';
  import { formatAlt, formatDistance } from '#lib/ui/units';

  let {
    plan,
    commit,
    trip,
    url
  }: { plan: PlanState; commit: (next: TaskPoint[]) => void; trip: HikeFlyState; url: string } = $props();

  const DAY = 86_400_000;
  /** The forecast covers this many days. */
  const FORECAST = 7;
  /** With less than this on foot the walk only leads to the launch. */
  const SHORT_M = 1000;
  const first = dayOf(Date.now());
  const last = dayOf(Date.now() + (FORECAST - 1) * DAY);

  let day = $state(first);
  let days = $state(1);
  let restFrom = $state('22:30');
  let restTo = $state('05:00');
  let level = $state<PilotLevel>('skilled');
  let running = $state(false);
  let error = $state('');
  let style = $state<Style>('fastest');
  let result = $state.raw<{ points: TaskPoint[]; offset: number; plans: Record<Style, Outcome> } | null>(null);
  let again = false;
  const worker = new TripWorker();

  const own = $derived(trip.own(plan.points));
  /** The result while the points are still those it was made from. */
  const current = $derived(result?.points === own ? result : null);
  const chosen = $derived.by(() => {
    const o = current?.plans[style];
    return o && 'plan' in o ? o.plan : null;
  });
  const route = $derived(chosen ? routeOf(own[0], chosen) : []);
  /** The planner already shows the chosen plan as its route. */
  const used = $derived(plan.points !== own);

  $effect(() => {
    trip.shown = used ? null : chosen;
  });
  onDestroy(() => {
    trip.shown = null;
    worker.stop();
  });

  $effect(() => {
    if (trip.asked) untrack(() => void run());
  });

  async function run() {
    again = running;
    if (running) return;

    running = true;
    do {
      again = false;
      error = '';
      const points = own;
      try {
        const [start, takeoffs] = [points[0], await knownSites()];
        // The clock of the start, else that of the browser.
        const offset = await loadForecast(start.lat, start.lon)
          .then((f) => f.utcOffset)
          .catch(() => undefined);
        const zone = offset ?? -new Date().getTimezoneOffset() * 60;
        const dates = Array.from({ length: days }, (_, i) => dayOf(Date.parse(day) + i * DAY, 0)).filter(
          (d) => d <= last
        );
        const plans = await worker.run(url, {
          points: points.map(({ lat, lon }) => ({ lat, lon })),
          takeoffs: takeoffs.map(({ lat, lon }) => ({ lat, lon })),
          awake: awakeOn(dates, { from: restFrom, to: restTo }, zone, Date.now()),
          polar: $state.snapshot(glide.polar) ?? DEFAULT_POLAR,
          speeds: { ...walkPrefs.speeds },
          level,
          margin: glide.inputs.margin
        });
        result = { points, offset: zone, plans };
      } catch (e) {
        error = m.hikefly_failed({ message: e instanceof Error ? e.message : String(e) });
      }
      // The points may have changed while the search was running.
    } while (again as boolean);

    running = false;
  }

  function use() {
    const next = route;
    const from = own;
    commit(next);
    trip.apply(next, from);
  }

  const FAILURES: Record<Failure, () => string> = {
    'too-far': m.hikefly_too_far,
    'no-paths': m.hikefly_no_paths,
    'no-weather': m.hikefly_no_weather,
    start: m.hikefly_start,
    none: m.hikefly_none
  };
  const STYLES: { id: Style; label: () => string }[] = [
    { id: 'fastest', label: m.hikefly_fastest },
    { id: 'safest', label: m.hikefly_safest }
  ];
  const flights = (p: TripPlan) => p.legs.filter((l) => !l.walk).length;
  const when = (t: number, offset: number) =>
    `${new Date(`${dayOf(t, offset)}T12:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}, ${clockOf(t, offset)}`;
</script>

<div class="grid">
  <p class="warn" role="note">{m.hikefly_warning()}</p>

  <form
    class="grid"
    onsubmit={(e) => {
      e.preventDefault();
      void run();
    }}
  >
    <div class="pair">
      <label>{m.hikefly_day()}<input type="date" required min={first} max={last} bind:value={day} /></label>
      <label>{m.hikefly_days()}<input type="number" required min="1" max={FORECAST} bind:value={days} /></label>
      <label>{m.hikefly_rest_from()}<input type="time" required bind:value={restFrom} /></label>
      <label>{m.hikefly_rest_to()}<input type="time" required bind:value={restTo} /></label>
    </div>
    <label>
      {m.plandata_level()}
      <select bind:value={level}>
        <option value="relaxed">{m.plandata_level_relaxed()}</option>
        <option value="skilled">{m.plandata_level_skilled()}</option>
        <option value="expert">{m.plandata_level_expert()}</option>
      </select>
    </label>
    {#if own.length < 2}<p class="muted">{m.hikefly_points()}</p>{/if}
    <button type="submit" disabled={own.length < 2 || running}>
      {running ? m.hikefly_running() : m.hikefly_find()}
    </button>
  </form>

  {#if error}<p class="failed" role="alert">{error}</p>{/if}

  <div class="grid" role="status">
    {#if current}
      {#each STYLES as s (s.id)}
        {@const o = current.plans[s.id]}
        {#if 'plan' in o}
          {@const p = o.plan}
          <button type="button" class="card" aria-pressed={style === s.id} onclick={() => (style = s.id)}>
            <strong>{s.label()}</strong>
            <span>{m.hikefly_arrival({ time: when(p.arrival, current.offset) })}</span>
            <span>
              {m.walk_total()}
              {formatDistance(p.walk.distance, unitPrefs.units)}, {formatDuration(p.walk.seconds)}
            </span>
            <span>
              {m.walk_climb({
                up: formatAlt(p.walk.climb.ascent, unitPrefs.units),
                down: formatAlt(p.walk.climb.descent, unitPrefs.units)
              })}
            </span>
            <span>{m.hikefly_air({ distance: formatDistance(p.flown, unitPrefs.units) })}</span>
            <span>{m.hikefly_counts({ launches: Math.max(0, flights(p) - 1), nights: p.nights.length })}</span>
          </button>
        {:else}
          <p class="card"><strong>{s.label()}</strong> <span>{FAILURES[o.failure]()}</span></p>
        {/if}
      {/each}
      {#if chosen && !flights(chosen)}
        <p class="muted">{m.hikefly_no_flight()}</p>
      {:else if chosen && chosen.walk.distance < SHORT_M}
        <p class="muted">{m.hikefly_no_walk()}</p>
      {/if}
    {/if}
  </div>

  {#if chosen && !used}
    <p class="muted">{m.hikefly_legend()}</p>
    {#if route.length > MAX_ROUTE_POINTS}<p class="muted">{m.hikefly_too_many({ max: MAX_ROUTE_POINTS })}</p>{/if}
    <button type="button" disabled={route.length > MAX_ROUTE_POINTS} onclick={use}>{m.hikefly_use()}</button>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-md);
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  input {
    width: 100%;
    min-width: 0;
  }
  p {
    margin: 0;
  }
  .warn {
    padding-left: var(--space-2);
    border-left: 3px solid var(--warning, #f5a524);
  }
  .muted {
    color: var(--muted);
  }
  .failed {
    color: var(--danger);
  }
  .card {
    display: grid;
    gap: var(--space-1);
    justify-items: start;
    height: auto;
    padding: var(--space-2) var(--space-3);
    text-align: left;
  }
</style>
