<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { communityClient } from '#lib/community/api';
  import { type FollowKind, followLabel, groupFollows, siteTarget } from '#lib/community/follow';
  import { m } from '#lib/paraglide/messages';
  import type { Follow, Pilot } from '#lib/sync/api/http';

  let { follows, onchange }: { follows: Follow[]; onchange: () => Promise<void> } = $props();

  const GROUPS: { kind: FollowKind; title: () => string }[] = [
    { kind: 'pilot', title: () => m.community_following_pilots() },
    { kind: 'club', title: () => m.community_following_clubs() },
    { kind: 'site', title: () => m.community_following_sites() }
  ];

  let site = $state('');
  let blocks = $state.raw<Pilot[]>([]);
  let error = $state('');
  let busy = $state(false);
  const grouped = $derived(groupFollows(follows));
  const target = $derived(siteTarget(site));

  async function run(call: () => Promise<void>) {
    busy = true;
    error = '';
    try {
      await call();
    } catch (e) {
      error = m.community_error({ error: clubError(e) });
    } finally {
      busy = false;
    }
  }

  const loadBlocks = () =>
    run(async () => {
      blocks = await communityClient().listBlocks();
    });

  $effect(() => void loadBlocks());

  const add = (e: SubmitEvent) => {
    e.preventDefault();
    if (!target) return Promise.resolve();

    return run(async () => {
      await communityClient().follow(target);
      site = '';
      await onchange();
    });
  };

  const unfollow = (f: Follow) =>
    run(async () => {
      await communityClient().unfollow(f.target);
      await onchange();
    });

  const unblock = (p: Pilot) =>
    run(async () => {
      await communityClient().unblockPilot(p.id);
      blocks = blocks.filter((b) => b.id !== p.id);
    });
</script>

<div class="wrap">
  <p role="alert" class="error">{error}</p>

  <form class="add" onsubmit={add}>
    <label>
      {m.community_site_label()}
      <input bind:value={site} maxlength="80" autocomplete="off" />
    </label>
    <button type="submit" disabled={busy || !target}>{m.community_site_add()}</button>
  </form>

  {#if !follows.length}<p class="muted">{m.community_following_empty()}</p>{/if}
  {#each GROUPS as { kind, title } (kind)}
    {#if grouped[kind].length}
      <section>
        <h3>{title()}</h3>
        <ul>
          {#each grouped[kind] as f (`${kind}:${followLabel(f)}`)}
            <li>
              <span>{followLabel(f)}</span>
              <button
                type="button"
                disabled={busy}
                aria-label={m.community_unfollow({ pilot: followLabel(f) })}
                onclick={() => void unfollow(f)}
              >
                {m.community_unfollow_short()}
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/each}

  <section>
    <h3>{m.community_blocks()}</h3>
    {#if !blocks.length}<p class="muted">{m.community_blocks_empty()}</p>{/if}
    <ul>
      {#each blocks as p (p.id)}
        <li>
          <span>{p.name}</span>
          <button
            type="button"
            disabled={busy}
            aria-label={m.community_unblock({ pilot: p.name })}
            onclick={() => void unblock(p)}
          >
            {m.community_unblock_short()}
          </button>
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .wrap {
    display: grid;
    gap: var(--space-3);
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  h3 {
    margin: 0 0 var(--space-2);
    font-size: 1em;
  }
  ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  .error:empty {
    display: none;
  }
</style>
