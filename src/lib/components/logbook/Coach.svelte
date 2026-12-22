<script lang="ts">
  import { LOW_AGL } from '@linogics/updraft-analysis/domain/analysis/safety';

  import { type Advice, advice, ADVICE_RECENT } from '#lib/coach/advice';
  import { timeBudget } from '#lib/coach/budget';
  import type { CoachItem } from '#lib/coach/figures';
  import { STEEP_BANK, STRONG_WIND, WEAK_CLIMB } from '#lib/coach/figures';
  import { coachItems, countsForCoach } from '#lib/coach/local';
  import { profile } from '#lib/coach/profile';
  import { MIN_MONTH_CIRCLES, progress } from '#lib/coach/progress';
  import { coachWorker } from '#lib/coach/worker';
  import BarChart from '#lib/components/logbook/BarChart.svelte';
  import CoachCalendar from '#lib/components/logbook/CoachCalendar.svelte';
  import { isDemoFlight } from '#lib/demo/demoFlights';
  import { localDate } from '#lib/domain/formats/common';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { FlightSummary } from '#lib/plugins/api';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { flightRepository } from '#lib/storage';
  import { studioHref } from '#lib/storage/importFlights';
  import { formatAirtime, formatDate, formatNumber } from '#lib/ui/format';
  import { formatAlt, formatSpeed, formatVario } from '#lib/ui/units';

  let {
    flights,
    shown,
    calendar,
    day,
    onday
  }: {
    flights: FlightSummary[];
    shown: FlightSummary[];
    /** The selection without its date filter, so picking a day keeps the whole year. */
    calendar: FlightSummary[];
    /** The one day the logbook is filtered to, or empty. */
    day: string;
    onday: (date: string) => void;
  } = $props();

  // Every part starts folded. Nothing is computed before the pilot opens one that needs the tracks.
  const open = $state({ profile: false, advice: false, progress: false, time: false, calendar: false });
  const needsFigures = $derived(open.profile || open.advice || open.progress || open.time);

  // Null until the first run is done.
  let result = $state.raw<{ items: CoachItem[]; missing: number; failed: number } | null>(null);
  let reading = $state<{ done: number; total: number } | null>(null);

  const u = $derived(unitPrefs.units);
  const total = $derived(shown.filter(countsForCoach).length);
  const items = $derived(result?.items ?? []);
  const prof = $derived(profile(items));

  const months = $derived(progress(items));
  const monthFmt = new Intl.DateTimeFormat(getLocale(), { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const monthLabel = (month: string) => monthFmt.format(new Date(`${month}-01`));
  const CHARTS = [
    { key: 'centring', label: m.coach_centring, format: (v: number) => percent(v) },
    { key: 'climb', label: m.coach_climb, format: (v: number) => formatVario(v, u) },
    { key: 'bank', label: m.coach_bank, format: (v: number) => `${formatNumber(v, 0)}°` }
  ] as const;
  const trend = $derived(months.filter((x) => x.circles >= MIN_MONTH_CIRCLES).length >= 2);

  const budget = $derived(timeBudget(items));
  const PHASES = { thermalling: m.coach_thermalling, gliding: m.coach_gliding, searching: m.coach_searching };

  // The logbook lists the newest flight first.
  const recent = $derived(shown.filter(countsForCoach).slice(0, ADVICE_RECENT));
  const noGround = $derived(recent.filter((f) => items.some((i) => i.id === f.id && !i.terrain)).length);
  const noWind = $derived(recent.filter((f) => items.some((i) => i.id === f.id && i.terrain?.leeS === null)).length);
  const lastFlight = $derived(
    flights
      .filter((f) => !isDemoFlight(f))
      .reduce<string | null>((last, f) => (last && last > f.date ? last : f.date), null)
  );
  // Ground figures cached for older flights stay out, the advice is about the recent ones.
  const recentIds = $derived(new Set(recent.map((f) => f.id)));
  const tips = $derived(
    advice(
      items.map((i) => (recentIds.has(i.id) ? i : { ...i, terrain: undefined })),
      lastFlight,
      localDate(Date.now())
    )
  );

  // A newer run supersedes this one, so a changed filter never mixes two selections.
  $effect(() => {
    if (!needsFigures) return;
    let current = true;
    const list = shown;
    // Ground heights load from the network, so only an open advice part asks for them.
    const terrainIds = open.advice ? recentIds : undefined;
    const worker = coachWorker();
    reading = { done: 0, total };

    void coachItems(list, {
      repo: flightRepository,
      compute: worker.compute,
      terrainIds,
      isCurrent: () => current,
      onProgress: (done, all) => (reading = { done, total: all })
    })
      .then((res) => {
        if (!res) return;
        result = res;
        reading = null;
      })
      .finally(worker.close);

    return () => {
      current = false;
      worker.close();
    };
  });

  const percent = (v: number) => `${formatNumber(v * 100, 0)} %`;
  const climb = (v: number | null) => (v === null ? '–' : formatVario(v, u));

  function textOf(a: Advice): { title: string; evidence: string; practise: string } {
    switch (a.rule) {
      case 'lee':
        return {
          title: m.coach_lee_title(),
          evidence: m.coach_lee_evidence({
            time: formatAirtime(a.seconds * 1000),
            height: formatAlt(LOW_AGL, u),
            wind: formatSpeed(STRONG_WIND, u)
          }),
          practise: m.coach_lee_practise()
        };
      case 'low':
        return {
          title: m.coach_low_title(),
          evidence: m.coach_low_evidence({ low: a.low, circles: a.circles, height: formatAlt(LOW_AGL, u) }),
          practise: m.coach_low_practise()
        };
      case 'break':
        return {
          title: m.coach_break_title(),
          evidence: m.coach_break_evidence({ days: a.days }),
          practise: m.coach_break_practise()
        };
      case 'steep':
        return {
          title: m.coach_steep_title(),
          evidence: m.coach_steep_evidence({
            count: a.steep,
            bank: STEEP_BANK,
            climb: climb(a.climb),
            other: climb(a.other)
          }),
          practise: m.coach_steep_practise()
        };
      case 'weak':
        return {
          title: m.coach_weak_title(),
          evidence: m.coach_weak_evidence({ share: Math.round(a.share * 100), climb: climb(WEAK_CLIMB) }),
          practise: m.coach_weak_practise()
        };
    }
  }
</script>

{#snippet status()}
  {#if !total}
    <p class="muted">{m.coach_none()}</p>
  {:else if reading}
    <p class="muted" role="status">{m.coach_reading(reading)}</p>
  {/if}
  {#if total && result?.missing}<p class="muted">{m.coach_missing({ count: result.missing })}</p>{/if}
  {#if total && result?.failed}<p class="muted">{m.coach_failed({ count: result.failed })}</p>{/if}
{/snippet}

<div class="coach">
  <p class="muted">{m.coach_disclaimer()}</p>

  <details bind:open={open.profile}>
    <summary>{m.coach_profile()}</summary>
    {@render status()}
    {#if total && result}
      {#if !prof.circles}
        <p class="muted">{m.coach_no_circles()}</p>
      {:else}
        {#if !prof.enough}<p>{m.coach_few_circles({ count: prof.circles })}</p>{/if}
        <p class="muted">{m.coach_basis({ circles: prof.circles, flights: prof.flights })}</p>
        <dl>
          <dt>{m.coach_bank()}</dt>
          <dd>{prof.bank === null ? '–' : `${formatNumber(prof.bank, 0)}°`}</dd>
          <dt>{m.coach_radius()}</dt>
          <dd>{prof.radius === null ? '–' : formatAlt(prof.radius, u)}</dd>
          <dt>{m.coach_centring()}</dt>
          <dd>{prof.centring === null ? '–' : percent(prof.centring)}</dd>
          <dt>{m.coach_climb()}</dt>
          <dd>{climb(prof.climb)}</dd>
          <dt>{m.coach_balance()}</dt>
          <dd>
            {prof.leftShare === null
              ? '–'
              : m.coach_left_right({
                  left: Math.round(prof.leftShare * 100),
                  right: 100 - Math.round(prof.leftShare * 100)
                })}
          </dd>
        </dl>
        <p class="muted">{m.coach_centring_hint()}</p>
        <table>
          <caption>{m.coach_by_bank()}</caption>
          <thead>
            <tr>
              <th scope="col">{m.coach_col_bank()}</th>
              <th scope="col" class="num">{m.coach_col_circles()}</th>
              <th scope="col" class="num">{m.coach_col_climb()}</th>
            </tr>
          </thead>
          <tbody>
            {#each prof.bands as b (b.from)}
              <tr>
                <th scope="row">
                  {b.to === null ? m.coach_band_over({ from: b.from }) : m.coach_band({ from: b.from, to: b.to })}
                </th>
                <td class="num">{b.circles}</td>
                <td class="num">{climb(b.climb)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    {/if}
  </details>

  <details bind:open={open.advice}>
    <summary>{m.coach_advice()}</summary>
    {@render status()}
    <!-- The break rule needs no track, so it also shows without one. -->
    {#if !total || result}
      {#if tips.length}
        <ol class="tips">
          {#each tips as a (a.rule)}
            {@const t = textOf(a)}
            <li>
              <strong>{t.title}</strong>
              <p>{t.evidence}</p>
              {#if a.flights.length}
                <p class="muted">
                  {m.coach_evidence()}:
                  {#each a.flights as f (f.id)}<a href={studioHref([f.id])}>{formatDate(f.date)}</a>{/each}
                </p>
              {/if}
              <p><span class="muted">{m.coach_practise()}:</span> {t.practise}</p>
            </li>
          {/each}
        </ol>
      {:else if total && prof.enough && !reading}
        <p>{m.coach_nothing()}</p>
      {/if}
      {#if total}
        {#if !prof.enough}<p class="muted">{m.coach_little()}</p>{/if}
        {#if noGround && !reading}<p class="muted">{m.coach_no_ground({ count: noGround })}</p>{/if}
        {#if noWind && !reading}<p class="muted">{m.coach_no_wind({ count: noWind })}</p>{/if}
        <p class="muted">{m.coach_recent({ count: recent.length })}</p>
      {/if}
      {#if tips.some((a) => a.rule === 'break')}<p class="muted">{m.coach_break_all()}</p>{/if}
    {/if}
  </details>

  <details bind:open={open.progress}>
    <summary>{m.coach_progress()}</summary>
    {@render status()}
    {#if total && result}
      {#if !trend}
        <p class="muted">{m.coach_progress_few({ count: MIN_MONTH_CIRCLES })}</p>
      {:else}
        <div class="charts">
          {#each CHARTS as c (c.key)}
            <BarChart
              bars={months.map((x) => ({ label: monthLabel(x.month), value: x[c.key] }))}
              label={c.label()}
              format={c.format}
            />
          {/each}
        </div>
        <p class="muted">{m.coach_progress_hint({ count: MIN_MONTH_CIRCLES })}</p>
        <details>
          <summary>{m.coach_values()}</summary>
          <table>
            <thead>
              <tr>
                <th scope="col">{m.coach_col_month()}</th>
                <th scope="col" class="num">{m.coach_col_centring()}</th>
                <th scope="col" class="num">{m.coach_col_climb()}</th>
                <th scope="col" class="num">{m.coach_col_bank()}</th>
              </tr>
            </thead>
            <tbody>
              {#each months as x (x.month)}
                <tr>
                  <th scope="row">{monthLabel(x.month)}</th>
                  {#each CHARTS as c (c.key)}
                    {@const v = x[c.key]}
                    <td class="num">{v === null ? '–' : c.format(v)}</td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </details>
      {/if}
    {/if}
  </details>

  <details bind:open={open.time}>
    <summary>{m.coach_time()}</summary>
    {@render status()}
    {#if total && budget}
      <!-- The list below says the same in text. -->
      <div class="budget" aria-hidden="true">
        {#each budget as b (b.kind)}<span class={b.kind} style:flex-grow={b.share}></span>{/each}
      </div>
      <dl>
        {#each budget as b (b.kind)}
          <dt><span class="swatch {b.kind}" aria-hidden="true"></span>{PHASES[b.kind]()}</dt>
          <dd>{percent(b.share)} · {formatAirtime(b.seconds * 1000)}</dd>
        {/each}
      </dl>
    {/if}
  </details>

  <details bind:open={open.calendar}>
    <summary>{m.coach_calendar()}</summary>
    {#if open.calendar}
      <CoachCalendar flights={calendar.filter((f) => !isDemoFlight(f))} {day} {onday} />
    {/if}
  </details>
</div>

<style>
  .coach {
    display: grid;
    gap: var(--space-2);
  }
  p {
    margin: var(--space-2) 0 0;
    font-size: var(--text-md);
  }
  .charts {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .budget {
    display: flex;
    gap: 2px;
    height: 12px;
    margin-top: var(--space-2);
  }
  .budget span {
    flex-basis: 0;
    border-radius: 2px;
  }
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: var(--space-2);
    border-radius: 2px;
  }
  /* Three hues that stay apart for colour blind pilots on the panel surface. */
  .thermalling {
    background: #d95926;
  }
  .gliding {
    background: #3987e5;
  }
  .searching {
    background: #199e70;
  }
  .tips {
    margin: var(--space-2) 0 0;
    padding-left: var(--space-5);
  }
  .tips li {
    margin-bottom: var(--space-3);
  }
  .tips a {
    display: inline-block;
    min-width: 24px;
    min-height: 24px;
    margin-right: var(--space-2);
  }
  .muted {
    color: var(--muted);
  }
  details {
    border-top: 1px solid var(--border);
  }
  summary {
    min-height: var(--control-h);
    padding: var(--space-1) 0;
    font-weight: 600;
    cursor: pointer;
  }
  dl {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    margin: var(--space-2) 0 0;
  }
  dd {
    margin: 0;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  table {
    width: 100%;
    margin-top: var(--space-2);
    border-collapse: collapse;
  }
  caption {
    text-align: left;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  th,
  td {
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--border);
    text-align: left;
    font-weight: 400;
  }
  thead th {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
