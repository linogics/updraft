<script lang="ts">
  import { goto } from '$app/navigation';

  import { clubError } from '#lib/club/errors';
  import { parseRoute, type RouteData, routeName } from '#lib/club/routes';
  import { m } from '#lib/paraglide/messages';
  import { routeLength } from '#lib/plan/saved';
  import { savedPlans } from '#lib/plan/savedPlans.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { ClubRoute } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDate } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  /** Planner routes the members shared with the club. */
  let { clubId }: { clubId: string } = $props();

  type Row = ClubRoute & { route: RouteData | null };

  let rows = $state.raw<Row[]>([]);
  let next = $state('');
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');

  async function more(token: string) {
    const club = clubId;
    busy = true;
    error = '';

    try {
      const page = await syncClient.clubsApi().listClubRoutes(club, token);
      // The pilot switched clubs while the page loaded.
      if (club !== clubId) return;

      const added = page.items.map((r) => ({ ...r, route: parseRoute(r.data) }));
      rows = [...rows, ...added];
      next = page.next;
      loaded = true;
    } catch (e) {
      if (club === clubId) error = clubError(e);
    } finally {
      if (club === clubId) busy = false;
    }
  }

  const details = (r: Row) =>
    [
      formatDate(r.created.toLocaleDateString('sv')),
      ...(r.route
        ? [
            formatDistance(routeLength(r.route.points), unitPrefs.units),
            m.club_route_points({ n: r.route.points.length })
          ]
        : [])
    ].join(' · ');

  function open(name: string, route: RouteData) {
    // The planner shows it as an unsaved draft. Leaving a changed plan asked before this page opened.
    savedPlans.pending = { ...route, name: routeName(name) };
    void goto('/plan');
  }

  async function remove(r: Row) {
    if (!confirm(m.club_route_confirm_delete({ name: r.name }))) return;

    error = '';
    try {
      await syncClient.clubsApi().deleteClubRoute(clubId, r.id);
      rows = rows.filter((x) => x.id !== r.id);
    } catch (e) {
      error = clubError(e);
    }
  }

  // Starts again for another club.
  $effect(() => {
    void clubId;
    rows = [];
    next = '';
    loaded = false;
    void more('');
  });
</script>

<div role="alert">{error}</div>
{#if loaded && !rows.length && !next}
  <p class="muted">{m.club_routes_empty()}</p>
{/if}
<ul>
  {#each rows as r (r.id)}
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
          <button aria-label={m.club_route_open_aria({ name: r.name })} onclick={() => open(r.name, route)}>
            {m.club_route_open()}
          </button>
        {/if}
        {#if r.canDelete}
          <button
            disabled={syncClient.readOnly}
            title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
            aria-label={m.plans_delete_aria({ name: r.name })}
            onclick={() => remove(r)}
          >
            {m.common_delete()}
          </button>
        {/if}
      </span>
    </li>
  {/each}
</ul>
{#if next}
  <button onclick={() => more(next)} disabled={busy}>{m.club_fly_days_more()}</button>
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
    gap: var(--space-2);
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
