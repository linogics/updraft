<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { canDeleteComment, type Mention } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';
  import type { ClubComment, ClubRole } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDateTime } from '#lib/ui/format';

  import CommentBox from './CommentBox.svelte';

  /** The comments of one shared flight. `oncount` reports the new number after an add or a delete. */
  let {
    clubId,
    flightKey,
    role,
    flightOwner,
    members,
    oncount
  }: {
    clubId: string;
    flightKey: string;
    role: ClubRole;
    flightOwner: boolean;
    members: Mention[];
    oncount?: (count: number) => void;
  } = $props();

  let comments = $state.raw<ClubComment[]>([]);
  let loaded = $state(false);
  let error = $state('');
  let editing = $state('');
  const self = $derived(syncClient.userId);
  const byId = $derived(new Map(members.map((x) => [x.id, x])));

  async function load() {
    try {
      comments = await syncClient.clubsApi().listComments(clubId, flightKey);
      loaded = true;
      oncount?.(comments.length);
    } catch (e) {
      error = clubError(e);
    }
  }

  async function run(call: () => Promise<unknown>) {
    error = '';
    try {
      await call();
    } catch (e) {
      error = clubError(e);
      throw e;
    }

    await load();
  }

  const add = (text: string, ids: string[]) =>
    run(() => syncClient.clubsApi().addComment(clubId, flightKey, text, ids));

  async function edit(c: ClubComment, text: string, ids: string[]) {
    await run(() => syncClient.clubsApi().editComment(clubId, c.id, text, ids));
    editing = '';
  }

  function remove(c: ClubComment) {
    void run(() => syncClient.clubsApi().deleteComment(clubId, c.id)).catch(() => {});
  }

  // Names the author typed stay plain text. The picked members of a comment only seed the edit box.
  const mentionsOf = (c: ClubComment): Mention[] => c.mentionIds.flatMap((id) => byId.get(id) ?? []);

  $effect(() => {
    void [clubId, flightKey];
    comments = [];
    loaded = false;
    void load();
  });
</script>

<div role="alert">{error}</div>
{#if loaded && !comments.length}<p class="muted">{m.social_comments_empty()}</p>{/if}
<ul>
  {#each comments as c (c.id)}
    <li>
      <p class="head">
        <strong>{c.author ? c.author.name || m.sync_pilot_fallback() : m.social_former_member()}</strong>
        <span class="muted">{formatDateTime(c.created.getTime())}</span>
        {#if c.updated}<span class="muted">({m.social_edited()})</span>{/if}
      </p>
      {#if editing === c.id}
        <CommentBox
          {members}
          initial={c.text}
          initialMentions={mentionsOf(c)}
          label={m.social_comment_label()}
          sendLabel={m.social_save()}
          onsubmit={(text, ids) => edit(c, text, ids)}
          oncancel={() => (editing = '')}
        />
      {:else}
        <p class="text">{c.text}</p>
        <p class="actions">
          {#if c.author?.id === self}
            <button class="link" disabled={syncClient.readOnly} onclick={() => (editing = c.id)}>
              {m.social_edit()}
            </button>
          {/if}
          {#if canDeleteComment(c, self, role, flightOwner)}
            <button class="link" disabled={syncClient.readOnly} onclick={() => remove(c)}>{m.social_delete()}</button>
          {/if}
        </p>
      {/if}
    </li>
  {/each}
</ul>
<CommentBox {members} label={m.social_comment_label()} sendLabel={m.social_send()} onsubmit={add} />

<style>
  ul {
    display: grid;
    gap: var(--space-3);
    margin: 0 0 var(--space-3);
    padding: 0;
    list-style: none;
  }
  li {
    display: block;
  }
  p {
    margin: 0;
  }
  .head {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
  }
  .text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    gap: var(--space-3);
  }
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty {
    display: none;
  }
</style>
