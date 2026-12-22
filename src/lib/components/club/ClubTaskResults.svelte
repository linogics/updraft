<script lang="ts">
  import { untrack } from 'svelte';

  import { clubStudioHref } from '#lib/club';
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { ClubTaskResults } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatElapsed } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  /** The ranked list of one task. A server may score later than the share, so each opening reads it again. */
  let { clubId, taskId, name, open }: { clubId: string; taskId: string; name: string; open: boolean } = $props();

  // Its own state, a one way `open` would close the details again when the results arrive.
  let shown = $state(untrack(() => open));
  let results = $state.raw<ClubTaskResults | null>(null);
  let busy = $state(false);
  let error = $state('');

  async function load() {
    busy = true;
    error = '';

    try {
      results = await syncClient.clubsApi().getClubTaskResults(clubId, taskId);
    } catch (e) {
      error = clubError(e);
    } finally {
      busy = false;
    }
  }
</script>

<details bind:open={shown} ontoggle={(e) => e.currentTarget.open && !busy && void load()}>
  <summary>{m.club_task_results()}</summary>
  <div role="alert">{error}</div>
  <div role="status" class="muted">{busy && !results ? m.plandata_loading() : ''}</div>
  {#if results && !results.entries.length}
    <p class="muted">{m.club_task_results_empty()}</p>
  {:else if results}
    <table aria-label={m.club_task_results_of({ name })}>
      <thead>
        <tr>
          <th scope="col" class="num rank">{m.club_leaderboard_rank()}</th>
          <th scope="col">{m.export_row_pilot()}</th>
          <th scope="col" class="num">{m.club_task_result()}</th>
        </tr>
      </thead>
      <tbody>
        {#each results.entries as e (e.pilot.id)}
          {@const pilot = e.pilot.name || m.sync_pilot_fallback()}
          <tr>
            <td class="num">{e.rank}</td>
            <td class="pilot">
              <a href={clubStudioHref(clubId, e.key)} aria-label={m.club_task_flight_aria({ pilot })}>
                <bdi>{pilot}</bdi>
              </a>{#if e.pilot.id === syncClient.userId}<em>{m.club_you()}</em>{/if}
            </td>
            <td class="num">
              {e.timeMs === null
                ? formatDistance(e.distanceKm * 1000, unitPrefs.units)
                : formatElapsed(e.timeMs / 1000)}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <small class="muted">{m.club_leaderboard_version({ version: results.analysisVersion })}</small>
  {/if}
</details>

<style>
  details {
    flex-basis: 100%;
    min-width: 0;
  }
  summary {
    cursor: pointer;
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
    padding: var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .rank {
    width: 1%;
  }
  .pilot {
    overflow-wrap: anywhere;
  }
  em {
    margin-left: var(--space-2);
    padding: 1px var(--space-2);
    border: 1px solid var(--primary-hi);
    border-radius: 999px;
    color: var(--primary-hi);
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 500;
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty,
  [role='status']:empty {
    display: none;
  }
  .muted {
    color: var(--muted);
  }
</style>
