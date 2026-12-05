<script lang="ts">
  import { Code } from '@connectrpc/connect';

  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { xcPrefs } from '#lib/state/xcPrefs.svelte';
  import { ApiError, type Leaderboard } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatNumber } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';
  import { leagueLabel } from '#lib/xc/leagues';

  /** The season ranking the server computed from the shared flights. */
  let { clubId, onpilot }: { clubId: string; onpilot: (id: string) => void } = $props();

  const year = new Date().getFullYear();
  let season = $state(year);
  let board = $state.raw<Leaderboard | null>(null);
  // INVALID_ARGUMENT means the league of the pilot is a plugin league.
  let builtinOnly = $state(false);
  let error = $state('');

  $effect(() => {
    const [id, league, s] = [clubId, xcPrefs.league, season];
    let current = true;
    board = null;
    builtinOnly = false;
    error = '';

    syncClient
      .clubsApi()
      .getLeaderboard(id, league, s)
      .then(
        (b) => current && (board = b),
        (e) => {
          if (!current) return;
          if (e instanceof ApiError && e.code === Code.InvalidArgument) builtinOnly = true;
          else error = clubError(e);
        }
      );
    return () => (current = false);
  });
</script>

<section aria-labelledby="club-leaderboard">
  <h2 id="club-leaderboard">{m.club_cat_xc_points({ league: leagueLabel(xcPrefs.league) })}</h2>
  <p class="filter">
    <label for="club-season">{m.club_season()}</label>
    <select id="club-season" bind:value={season}>
      {#each [year, year - 1] as y (y)}<option value={y}>{y}</option>{/each}
    </select>
  </p>
  {#if builtinOnly}
    <p class="muted">{m.club_leaderboard_builtin_only()}</p>
  {:else if error}
    <p role="alert">{error}</p>
  {:else if board && !board.entries.length}
    <p class="muted">{m.club_leaderboard_empty()}</p>
  {:else if board}
    <table>
      <thead>
        <tr>
          <th scope="col" class="num">{m.club_leaderboard_rank()}</th><th scope="col">{m.export_row_pilot()}</th>
          <th scope="col" class="num">{m.club_leaderboard_points()}</th><th scope="col" class="num">
            {m.logbook_col_distance()}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each board.entries as e (e.pilot.id)}
          <tr>
            <td class="num">{e.rank}</td>
            <td>
              <button class="link" onclick={() => onpilot(e.pilot.id)}>
                {e.pilot.name || m.sync_pilot_fallback()}
              </button>{#if e.pilot.id === syncClient.userId}<em>{m.club_you()}</em>{/if}
            </td>
            <td class="num">{formatNumber(e.points, 2)}</td>
            <td class="num">{formatDistance(e.distanceKm * 1000, unitPrefs.units)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <small class="muted">{m.club_leaderboard_version({ version: board.analysisVersion })}</small>
  {/if}
</section>

<style>
  .filter {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-2);
  }
  [role='alert'] {
    color: var(--danger);
  }
  .muted {
    color: var(--muted);
    margin: 0;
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
    padding: var(--space-2) var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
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
</style>
