<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import type { Club } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { tagColor } from '#lib/ui/tagColor';

  /** Members read the list, admins and the owner change it. */
  let { club, onchanged }: { club: Club; onchanged?: () => void } = $props();

  let tags = $state.raw<string[]>([]);
  // The rename field of each tag, keyed by the stored name.
  let names = $state<Record<string, string>>({});
  let added = $state('');
  let error = $state('');
  let busy = $state(false);
  const writable = $derived(club.role !== 'member');

  async function load() {
    try {
      tags = await syncClient.clubsApi().listClubTags(club.id);
      names = Object.fromEntries(tags.map((t) => [t, t]));
    } catch (e) {
      error = clubError(e);
    }
  }

  async function act(call: () => Promise<unknown>) {
    error = '';
    busy = true;
    try {
      await call();
    } catch (e) {
      error = clubError(e);
    }

    await load();
    onchanged?.();
    busy = false;
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const name = added.trim();
    if (!name) return;

    added = '';
    void act(() => syncClient.clubsApi().putClubTag(club.id, name));
  }

  $effect(() => void load());
</script>

<section aria-labelledby="club-tags">
  <h2 id="club-tags">{m.club_tags()}</h2>
  {#if !tags.length}<p class="muted">{m.club_tags_none()}</p>{/if}
  <ul>
    {#each tags as t (t)}
      <li>
        {#if writable}
          <input maxlength="100" aria-label={m.club_tag_name({ tag: t })} bind:value={names[t]} />
          <button
            type="button"
            aria-label={m.club_tag_rename({ tag: t })}
            disabled={syncClient.readOnly || busy || !names[t]?.trim() || names[t].trim() === t}
            onclick={() => act(() => syncClient.clubsApi().putClubTag(club.id, names[t].trim(), t))}
          >
            {m.club_tag_rename_button()}
          </button>
          <button
            type="button"
            aria-label={m.club_tag_delete({ tag: t })}
            disabled={syncClient.readOnly || busy}
            onclick={() => act(() => syncClient.clubsApi().deleteClubTag(club.id, t))}
          >
            {m.common_delete()}
          </button>
        {:else}
          <span class="tag" style:--tag={tagColor(t)}>{t}</span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if writable}
    <form onsubmit={add}>
      <input maxlength="100" autocomplete="off" aria-label={m.club_tag_new()} bind:value={added} />
      <button type="submit" disabled={syncClient.readOnly || busy || !added.trim()}>{m.club_tag_add()}</button>
    </form>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0 0 var(--space-2);
    padding: 0;
    list-style: none;
  }
  li,
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .tag {
    padding: 0 var(--space-2);
    border: 1px solid var(--tag);
    border-radius: 999px;
    background: color-mix(in srgb, var(--tag) 18%, transparent);
    font-size: var(--text-sm);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
  }
  .error {
    margin-top: var(--space-2);
    color: var(--danger);
  }
</style>
