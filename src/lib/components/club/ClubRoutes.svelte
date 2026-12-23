<script lang="ts">
  import { parseClubTask } from '@linogics/updraft-analysis/club/task';
  import { tick, untrack } from 'svelte';

  import { openInPlanner } from '#lib/club/openInPlanner';
  import { RouteList, type RouteRow } from '#lib/club/routeList.svelte';
  import ClubTaskForm from '#lib/components/club/ClubTaskForm.svelte';
  import { m } from '#lib/paraglide/messages';
  import { routeLength } from '#lib/plan/saved';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { ClubRole } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { focusRow } from '#lib/ui/focusRow';
  import { formatDate } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  /** Planner routes the members shared with the club. */
  let { clubId, role }: { clubId: string; role: ClubRole } = $props();
  const canSetTasks = $derived(role !== 'member' && syncClient.hasClubTasks);

  const list = $derived(new RouteList(clubId, () => syncClient.clubsApi()));

  const details = (r: RouteRow) =>
    [
      formatDate(r.created.toLocaleDateString('sv')),
      ...(r.route
        ? [
            formatDistance(routeLength(r.route.points), unitPrefs.units),
            m.club_route_points({ n: r.route.points.length })
          ]
        : [])
    ].join(' · ');

  let ul: HTMLUListElement;

  // Delete and "Load more" can take their button away, so the focus moves to a row.
  async function loadMore() {
    const at = list.rows.length;
    await list.more(list.next);
    await tick();
    if (list.rows.length > at) focusRow(ul, at);
  }

  async function remove(r: RouteRow, at: number) {
    if (!confirm(m.club_route_confirm_delete({ name: r.name }))) return;

    await list.remove(r.id);
    await tick();
    focusRow(ul, at);
  }

  $effect(() => {
    const current = list;
    untrack(() => void current.more());
  });
</script>

<div role="alert">{list.error}</div>
<div role="status" class="muted">{list.busy && !list.loaded ? m.plandata_loading() : ''}</div>
{#if list.loaded && !list.rows.length && !list.next}
  <p class="muted">{m.club_routes_empty()}</p>
{/if}
<ul bind:this={ul} tabindex="-1" aria-label={m.club_tab_routes()}>
  {#each list.rows as r, i (r.id)}
    <li>
      <span class="what">
        <strong><bdi>{r.name}</bdi></strong>
        <span class="muted">
          {#if r.author}<bdi>{r.author.name || m.sync_pilot_fallback()}</bdi> ·{/if}
          {details(r)}
        </span>
        {#if !r.route}<span class="broken">{m.club_route_broken()}</span>{/if}
      </span>
      <span class="actions">
        {#if r.route}
          {@const route = r.route}
          <button aria-label={m.club_route_open_aria({ name: r.name })} onclick={() => openInPlanner(r.name, route)}>
            {m.club_route_open()}
          </button>
        {/if}
        {#if r.canDelete}
          <button
            disabled={syncClient.readOnly}
            title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
            aria-label={m.plans_delete_aria({ name: r.name })}
            onclick={() => remove(r, i)}
          >
            {m.common_delete()}
          </button>
        {/if}
        {#if canSetTasks && r.route && parseClubTask(r.route)}
          <ClubTaskForm {clubId} name={r.name} route={r.route} />
        {/if}
      </span>
    </li>
  {/each}
</ul>
{#if list.next}
  <button onclick={loadMore} disabled={list.busy}>{m.club_fly_days_more()}</button>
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
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  /* An open task form takes a row of its own. */
  .actions:has(:global(form)) {
    flex-basis: 100%;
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
  .broken {
    color: var(--danger);
  }
</style>
