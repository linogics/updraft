<script lang="ts">
  import { tick } from 'svelte';

  import { clubStudioHref } from '#lib/club';
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import type { FlyDay } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { focusRow } from '#lib/ui/focusRow';
  import { formatDate } from '#lib/ui/format';

  /** Flights of the same day and site, grouped by the server. */
  let { clubId }: { clubId: string } = $props();

  let days = $state.raw<FlyDay[]>([]);
  let next = $state('');
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');

  async function more(token: string) {
    const club = clubId;
    busy = true;
    error = '';

    try {
      const page = await syncClient.clubsApi().listFlyDays(club, token);
      // The pilot switched clubs while the page loaded.
      if (club !== clubId) return;

      days = [...days, ...page.days];
      next = page.next;
      loaded = true;
    } catch (e) {
      if (club === clubId) error = clubError(e);
    } finally {
      if (club === clubId) busy = false;
    }
  }

  let ul: HTMLUListElement;

  // "Load more" can take its button away, so the focus moves to the first new day.
  async function loadMore() {
    const at = days.length;
    await more(next);
    await tick();
    if (days.length > at) focusRow(ul, at);
  }

  // Starts again for another club.
  $effect(() => {
    void clubId;
    days = [];
    next = '';
    loaded = false;
    void more('');
  });
</script>

<div role="alert">{error}</div>
{#if loaded && !days.length}
  <p class="muted">{m.club_fly_days_empty()}</p>
{/if}
<ul bind:this={ul} tabindex="-1">
  {#each days as d (`${d.date}/${d.site}/${d.keys[0]}`)}
    {@const site = d.site || m.club_fly_days_no_site()}
    <li>
      <span class="what">
        <strong>{formatDate(d.date)}</strong>
        <span>{site}</span>
        <span class="muted">
          {m.club_fly_days_stats({
            flights: d.keys.length,
            pilots: d.pilotCount
          })}
        </span>
      </span>
      <a
        href={clubStudioHref(clubId, ...d.keys)}
        aria-label={`${m.club_fly_days_open({ count: d.keys.length })}, ${m.club_fly_days_open_aria({ date: d.date, site })}`}
      >
        {m.club_fly_days_open({ count: d.keys.length })}
      </a>
    </li>
  {/each}
</ul>
{#if next}
  <button onclick={loadMore} disabled={busy}>{m.club_fly_days_more()}</button>
{/if}

<style>
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0 0 var(--space-3);
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
  }
  .what {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty {
    display: none;
  }
  .muted {
    color: var(--muted);
    margin: 0;
  }
</style>
