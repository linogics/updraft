<script lang="ts">
  import { bearing } from '@linogics/updraft-analysis/domain/geo';

  import { heightNeeded } from '#lib/domain/glide';
  import type { Climb, WalkSpeeds } from '#lib/domain/walk';
  import { paramsOnTrack } from '#lib/gliders/polar';
  import { m } from '#lib/paraglide/messages';
  import { glide } from '#lib/state/glide.svelte';
  import type { PlanState } from '#lib/state/plan.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { walkPrefs } from '#lib/state/walkPrefs.svelte';
  import { formatDuration } from '#lib/ui/format';
  import { formatAlt, formatDistance } from '#lib/ui/units';

  let {
    plan,
    times,
    failed,
    paths
  }: {
    plan: PlanState;
    /** Walking seconds per leg, 0 for a flown leg. Undefined while the terrain loads or when it cannot. */
    times: number[] | undefined;
    failed: boolean;
    /** True when the server has a path network. */
    paths: boolean;
  } = $props();

  const walked = $derived(plan.points.slice(1).map((p) => !!p.walk));
  const onFoot = $derived(
    plan.legs.reduce((sum, d, i) => (walked[i] ? sum + (plan.walks?.[i]?.distance ?? d) : sum), 0)
  );
  const climbText = (c: Climb) =>
    m.walk_climb({ up: formatAlt(c.ascent, unitPrefs.units), down: formatAlt(c.descent, unitPrefs.units) });
  const total = $derived(
    plan.walks?.reduce<Climb>(
      (sum, w) => ({
        ascent: sum.ascent + (w?.climb.ascent ?? 0),
        descent: sum.descent + (w?.climb.descent ?? 0)
      }),
      { ascent: 0, descent: 0 }
    )
  );

  const SPEEDS: { key: keyof WalkSpeeds; label: () => string; step: number }[] = [
    { key: 'up', label: m.walk_up, step: 50 },
    { key: 'flat', label: m.walk_flat, step: 0.5 },
    { key: 'down', label: m.walk_down, step: 50 }
  ];
  const pending = $derived(failed ? '–' : '…');
</script>

<ol>
  <li class="head">
    <span>{m.glide_leg()}</span><span>{m.logbook_col_distance()}</span><span>{m.glide_needed()}</span>
  </li>
  {#each plan.legs as d, i (i)}
    <li>
      {#if walked[i]}
        {@const leg = plan.walks?.[i]}
        <span>{m.plan_walk_leg({ from: i + 1, to: i + 2 })}</span>
        <span>{formatDistance(leg?.distance ?? d, unitPrefs.units)}</span>
        <span title={m.walk_time()}>{times ? formatDuration(times[i]) : pending}</span>
        {#if leg}
          <span class="climb">
            {climbText(leg.climb)}{#if paths && !leg.line}<br />{m.walk_no_path()}{/if}
          </span>
        {/if}
      {:else}
        {@const track = bearing(plan.points[i], plan.points[i + 1])}
        {@const need = heightNeeded(
          d,
          track,
          glide.polar ? paramsOnTrack(glide.polar, track, glide.inputs) : glide.inputs
        )}
        <span>{m.plan_leg({ from: i + 1, to: i + 2 })}</span>
        <span>{formatDistance(d, unitPrefs.units)}</span>
        <span title={m.glide_needed()}>{need === null ? '–' : formatAlt(need, unitPrefs.units)}</span>
      {/if}
    </li>
  {/each}
</ol>

{#if walked.includes(true)}
  <p class="total">
    <strong>{m.walk_total()}</strong>
    {formatDistance(onFoot, unitPrefs.units)}, {times ? formatDuration(times.reduce((a, b) => a + b, 0)) : pending}
    {#if total}<br />{climbText(total)}{/if}
  </p>
  {#if failed}<p class="failed" role="alert">{m.walk_terrain_failed()}</p>{/if}
  <fieldset>
    <legend>{m.walk_speeds()}</legend>
    {#each SPEEDS as s (s.key)}
      <label>
        {s.label()}
        <input
          type="number"
          min={s.step}
          step="any"
          inputmode="decimal"
          value={walkPrefs.speeds[s.key]}
          onchange={(e) => {
            walkPrefs.set({ [s.key]: e.currentTarget.valueAsNumber });
            e.currentTarget.value = String(walkPrefs.speeds[s.key]);
          }}
        />
      </label>
    {/each}
  </fieldset>
{/if}

<style>
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: var(--text-md);
  }
  li {
    display: grid;
    grid-template-columns: 1fr auto 5em;
    gap: var(--space-2);
    text-align: right;
    padding: var(--space-1) 0;
    border-bottom: 1px solid var(--border);
  }
  li.head {
    color: var(--muted);
  }
  li > :first-child {
    text-align: left;
  }
  .climb {
    grid-column: 1 / -1;
    color: var(--muted);
  }
  .total,
  .failed {
    margin: var(--space-2) 0 0;
    font-size: var(--text-md);
  }
  .failed {
    color: var(--danger);
  }
  fieldset {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-md);
    color: var(--muted);
  }
  input {
    width: 90px;
  }
</style>
