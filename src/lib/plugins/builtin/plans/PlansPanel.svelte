<script lang="ts">
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { onMount } from 'svelte';

  import { clubError } from '#lib/club/errors';
  import { routeData, routeName } from '#lib/club/routes';
  import { m } from '#lib/paraglide/messages';
  import { routeLength } from '#lib/plan/saved';
  import { savedPlans } from '#lib/plan/savedPlans.svelte';
  import type { PlanState } from '#lib/state/plan.svelte';
  import { unitPrefs } from '#lib/state/units.svelte';
  import { QuotaError } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDate } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  let { plan }: { plan: PlanState } = $props();

  let error = $state('');

  /** Runs a storage action and shows its failure. */
  async function run(fn: () => Promise<void>) {
    error = '';
    try {
      await fn();
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  const open = $derived(savedPlans.list.find((p) => p.id === plan.openId));
  // The club to share with, the first one until the pilot picks another.
  let picked = $state('');
  const club = $derived(syncClient.clubs.find((c) => c.id === picked) ?? syncClient.clubs[0]);
  let sharing = $state(false);
  let shared = $state.raw<{ plan: string; text: string }>();
  // A retry of the same content keeps its id, so a lost answer does not share the route twice.
  let attempt = { content: '', id: '' };

  async function share() {
    if (!open || !club) return;

    const { id: planId } = open;
    const [clubId, clubName, name, data] = [club.id, club.name, routeName(open.name), routeData(open)];
    const content = JSON.stringify([clubId, name, data]);
    if (attempt.content !== content) attempt = { content, id: crypto.randomUUID() };
    error = '';
    shared = undefined;
    sharing = true;
    try {
      await syncClient.clubsApi().shareClubRoute(clubId, attempt.id, name, data);
      attempt = { content: '', id: '' };
      shared = { plan: planId, text: m.club_route_shared({ club: clubName }) };
    } catch (e) {
      error = e instanceof QuotaError ? m.club_route_full() : clubError(e);
    } finally {
      sharing = false;
    }
  }

  onMount(() => {
    void savedPlans.load();
    // A pull from the server can add, change or remove plans.
    return syncClient.onApplied(() => void savedPlans.load());
  });
</script>

<div class="plans">
  <!-- Nothing to save before the route has a leg. An open plan keeps its form, so it can still be renamed. -->
  {#if plan.points.length >= 2 || plan.openId !== null}
    <label>
      <span class="head">
        {m.plans_name()}
        <span role="status">
          {#if plan.dirty}<span class="dot" aria-hidden="true"></span><span class="sr">{m.plans_unsaved()}</span>{/if}
        </span>
      </span>
      <input type="text" bind:value={plan.name} />
    </label>
    <label>
      {m.plans_date()}
      <input type="date" bind:value={plan.date} />
    </label>
    <label>
      {m.plans_note()}
      <textarea rows="3" bind:value={plan.note}></textarea>
    </label>

    <div class="row">
      <button
        onclick={() => run(() => savedPlans.save(plan))}
        disabled={syncClient.readOnly || !plan.points.length || (plan.openId !== null && !plan.dirty)}
        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      >
        {m.common_save()}
      </button>
      <button
        onclick={() => run(() => savedPlans.saveAsNew(plan))}
        disabled={syncClient.readOnly || !plan.points.length}
        title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
      >
        {m.plans_save_as()}
      </button>
      <button onclick={() => savedPlans.newPlan(plan)}>{m.plans_new()}</button>
    </div>

    {#if open && club && syncClient.hasClubRoutes}
      <div class="row share">
        {#if syncClient.clubs.length > 1}
          <label>
            {m.club_pick()}
            <select value={club.id} onchange={(e) => (picked = e.currentTarget.value)}>
              {#each syncClient.clubs as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
            </select>
          </label>
        {/if}
        <button
          onclick={share}
          disabled={sharing || plan.dirty || syncClient.readOnly || !open.points.length}
          title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
        >
          {m.club_route_share()}
        </button>
      </div>
      {#if plan.dirty}<p class="empty">{m.club_route_save_first()}</p>{/if}
      <p class="empty" role="status">{shared?.plan === plan.openId && !plan.dirty ? shared?.text : ''}</p>
    {/if}
  {:else}
    <p class="empty">{m.plans_save_hint()}</p>
  {/if}

  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if savedPlans.list.length}
    <ul aria-label={m.plans_title()}>
      {#each savedPlans.list as saved (saved.id)}
        <li aria-current={saved.id === plan.openId ? 'true' : undefined}>
          <button
            class="open"
            aria-label={m.plans_open_aria({ name: saved.name })}
            onclick={() => savedPlans.open(plan, saved)}
          >
            <span class="name">{saved.name}</span>
            <span class="meta">
              {[saved.date && formatDate(saved.date), formatDistance(routeLength(saved.points), unitPrefs.units)]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
          <button
            class="icon"
            disabled={syncClient.readOnly}
            title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
            aria-label={m.plans_delete_aria({ name: saved.name })}
            onclick={() => run(async () => void (await savedPlans.remove(plan, saved)))}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="empty">{m.plans_empty()}</p>
  {/if}
</div>

<style>
  .plans {
    display: grid;
    gap: var(--space-3);
  }
  label {
    display: grid;
    gap: var(--space-1);
    font-size: var(--text-md);
    color: var(--muted);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  input,
  textarea {
    width: 100%;
    box-sizing: border-box;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .share {
    align-items: end;
  }
  .share label {
    flex: 1 1 8rem;
    min-width: 0;
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent, currentColor);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  li {
    display: flex;
    gap: var(--space-1);
    align-items: stretch;
    border-bottom: 1px solid var(--border);
  }
  li[aria-current='true'] .open {
    border-color: var(--accent, currentColor);
  }
  /* Flat rows split by rules, no card inside the panel. */
  .open {
    background: none;
    flex: 1;
    min-width: 0;
    display: grid;
    text-align: left;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .error {
    color: var(--danger);
    margin: 0;
    font-size: 0.85rem;
  }
  .meta,
  .empty {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
