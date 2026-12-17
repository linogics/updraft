<script lang="ts">
  import { calendarYear, flyingYears } from '#lib/coach/calendar';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { FlightSummary } from '#lib/plugins/api';
  import { formatAirtime, formatDate } from '#lib/ui/format';

  let { flights, day, onday }: { flights: FlightSummary[]; day: string; onday: (date: string) => void } = $props();

  const years = $derived(flyingYears(flights));
  let chosen = $state('');
  const year = $derived(years.includes(chosen) ? chosen : years[0]);
  const months = $derived(year ? calendarYear(flights, year) : []);
  const monthFmt = new Intl.DateTimeFormat(getLocale(), { month: 'long', timeZone: 'UTC' });
  const weekFmt = new Intl.DateTimeFormat(getLocale(), { weekday: 'narrow', timeZone: 'UTC' });
  // 1 January 2024 is a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) => weekFmt.format(new Date(Date.UTC(2024, 0, 1 + i))));
</script>

{#if !year}
  <p class="muted">{m.coach_calendar_none()}</p>
{:else}
  <label class="year">
    {m.coach_year()}
    <select value={year} onchange={(e) => (chosen = e.currentTarget.value)}>
      {#each years as y (y)}<option value={y}>{y}</option>{/each}
    </select>
  </label>
  <p class="muted">{m.coach_calendar_hint()}</p>
  <div class="months">
    {#each months as mo (mo.month)}
      <div class="month" role="group" aria-label={monthFmt.format(new Date(`${mo.month}-01`))}>
        <span class="name" aria-hidden="true">{monthFmt.format(new Date(`${mo.month}-01`))}</span>
        <div class="days">
          {#each weekdays as w, i (i)}<span class="week" aria-hidden="true">{w}</span>{/each}
          {#each { length: mo.offset }, i (i)}<span></span>{/each}
          {#each mo.days as d (d.date)}
            {#if d.flights}
              {@const text = m.coach_day({
                date: formatDate(d.date),
                time: formatAirtime(d.minutes * 60_000),
                count: d.flights
              })}
              <button
                type="button"
                class="day l{d.level}"
                data-date={d.date}
                aria-label={text}
                title={text}
                aria-pressed={day === d.date}
                onclick={() => onday(d.date)}
              >
                {d.day}
              </button>
            {:else}
              <span class="day" aria-hidden="true">{d.day}</span>
            {/if}
          {/each}
        </div>
      </div>
    {/each}
  </div>
  <p class="legend muted" aria-hidden="true">
    {m.coach_less()}
    {#each [1, 2, 3, 4] as l (l)}<span class="swatch l{l}"></span>{/each}
    {m.coach_more()}
  </p>
{/if}

<style>
  .muted {
    color: var(--muted);
  }
  p {
    margin: var(--space-2) 0 0;
    font-size: var(--text-md);
  }
  .year {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .months {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-3);
    margin-top: var(--space-2);
  }
  .name,
  .week {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .days {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 2px;
    text-align: center;
  }
  .day {
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 24px;
    padding: 0;
    border-radius: var(--radius-sm);
    color: var(--muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  button.day {
    height: auto;
    border: 0;
    color: var(--text);
    font-weight: 600;
    cursor: pointer;
  }
  /* One hue, stronger with more airtime. */
  .l1 {
    background: color-mix(in srgb, var(--primary) 30%, var(--surface));
  }
  .l2 {
    background: color-mix(in srgb, var(--primary) 50%, var(--surface));
  }
  .l3 {
    background: color-mix(in srgb, var(--primary) 75%, var(--surface));
  }
  .l4 {
    background: var(--primary);
  }
  button.l3,
  button.l4 {
    color: var(--primary-fg);
  }
  button[aria-pressed='true'] {
    outline: 2px solid var(--text);
    outline-offset: -2px;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: var(--space-half);
  }
  .swatch {
    width: 12px;
    height: 12px;
    border-radius: 2px;
  }
</style>
