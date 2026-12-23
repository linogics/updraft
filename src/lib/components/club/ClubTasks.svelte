<script lang="ts">
  import { tick, untrack } from 'svelte';

  import { openInPlanner } from '#lib/club/openInPlanner';
  import { PagedList } from '#lib/club/pagedList.svelte';
  import { parseRoute } from '#lib/club/routes';
  import { taskFigures, taskStatus } from '#lib/club/tasks';
  import ClubTaskResults from '#lib/components/club/ClubTaskResults.svelte';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { ClubRole, ClubTask } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { focusRow } from '#lib/ui/focusRow';
  import { formatDate } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  /** The tasks the admins of the club set. */
  let { clubId, role }: { clubId: string; role: ClubRole } = $props();

  const list = $derived.by(() => {
    const id = clubId;
    return new PagedList<ClubTask>(
      (token) => syncClient.clubsApi().listClubTasks(id, token),
      (task) => syncClient.clubsApi().deleteClubTask(id, task)
    );
  });
  // The page can stay open past midnight, so the day is read again when it shows and when the list changes.
  let shown = $state(0);
  const today = $derived.by(() => {
    void shown;
    void list.rows;
    return new Date().toLocaleDateString('sv');
  });
  const rows = $derived(
    list.rows.map((t) => ({
      ...t,
      status: taskStatus(t, today),
      route: parseRoute(t.data),
      figures: taskFigures(t.data)
    }))
  );
  // The results of the latest task that has begun show at once.
  const first = $derived(rows.find((t) => t.status !== 'upcoming')?.id);

  const STATUS = {
    upcoming: () => m.club_task_upcoming(),
    running: () => m.club_task_running(),
    over: () => m.club_task_over()
  };

  let ul: HTMLUListElement;

  /** Focuses the first control of the row, the results when it has no button. */
  const focus = (at: number) => focusRow(ul, at, 'button, summary');

  async function loadMore() {
    const at = list.rows.length;
    await list.more(list.next);
    await tick();
    if (list.rows.length > at) focus(at);
  }

  async function remove(t: ClubTask, at: number) {
    if (!confirm(m.club_task_confirm_delete({ name: t.name }))) return;

    await list.remove(t.id);
    await tick();
    focus(at);
  }

  $effect(() => {
    const current = list;
    untrack(() => void current.more());
  });
</script>

<svelte:document onvisibilitychange={() => shown++} />

<div role="alert">{list.error}</div>
<div role="status" class="muted">{list.busy && !list.loaded ? m.plandata_loading() : ''}</div>
{#if list.loaded && !list.rows.length && !list.next}
  <p class="muted">{m.club_tasks_empty()}</p>
{/if}
<ul bind:this={ul} tabindex="-1" aria-label={m.club_tab_tasks()}>
  {#each rows as t, i (t.id)}
    <li>
      <span class="what">
        <strong><bdi>{t.name}</bdi></strong>
        <span class="muted">
          {formatDate(t.firstDay)} – {formatDate(t.lastDay)} · <span class={t.status}>{STATUS[t.status]()}</span>
          {#if t.figures}
            · {formatDistance(t.figures.metres, unitPrefs.units)} · {m.club_route_points({ n: t.figures.points })}
          {/if}
        </span>
        {#if !t.figures}<span class="broken">{m.club_task_broken()}</span>{/if}
      </span>
      <span class="actions">
        {#if t.figures && t.route}
          {@const route = t.route}
          <button aria-label={m.club_route_open_aria({ name: t.name })} onclick={() => openInPlanner(t.name, route)}>
            {m.club_route_open()}
          </button>
        {/if}
        {#if role !== 'member'}
          <button
            disabled={syncClient.readOnly}
            title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
            aria-label={m.plans_delete_aria({ name: t.name })}
            onclick={() => remove(t, i)}
          >
            {m.common_delete()}
          </button>
        {/if}
      </span>
      <ClubTaskResults {clubId} taskId={t.id} name={t.name} open={t.id === first} />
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
  .running {
    color: var(--text);
    font-weight: 600;
  }
  .broken {
    color: var(--danger);
  }
</style>
