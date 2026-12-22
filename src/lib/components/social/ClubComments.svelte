<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { canDeleteComment, type Mention, rankTop, withKudos } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';
  import type { ClubComment, ClubRole } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDateTime } from '#lib/ui/format';

  import CommentBox from './CommentBox.svelte';
  import KudosButton from './KudosButton.svelte';

  /** The comments of one shared flight, oldest at the top. `onchange` reports an add or a delete. */
  let {
    clubId,
    flightKey,
    role,
    flightOwner,
    members,
    onchange
  }: {
    clubId: string;
    flightKey: string;
    role: ClubRole;
    flightOwner: boolean;
    members: Mention[];
    onchange?: (delta: 1 | -1) => void;
  } = $props();

  let comments = $state.raw<ClubComment[]>([]);
  // The top comments as the first page sent them. `top` ranks them with the loaded comments again after a kudos.
  let topPage = $state.raw<ClubComment[]>([]);
  const top = $derived(rankTop(topPage, comments));
  let next = $state('');
  let loaded = $state(false);
  let busy = $state(false);
  let error = $state('');
  let editing = $state('');
  const self = $derived(syncClient.userId);
  const topId = $props.id();

  // A slow answer for another flight must not replace the comments shown.
  let stamp = 0;
  let topStamp = 0;

  /** Loads the newest page, or with a token the next older one above the shown comments. */
  async function load(token = '') {
    const mine = ++stamp;
    busy = true;

    try {
      const page = await syncClient.clubsApi().listComments(clubId, flightKey, token);
      if (mine !== stamp) return;

      const older = page.items.toReversed();
      comments = token ? [...older, ...comments] : older;
      if (!token) topPage = page.top;

      next = page.next;
      loaded = true;
      error = '';
    } catch (e) {
      if (mine === stamp) error = clubError(e);
    } finally {
      if (mine === stamp) busy = false;
    }
  }

  async function run<T>(call: () => Promise<T>): Promise<T> {
    error = '';
    try {
      return await call();
    } catch (e) {
      error = clubError(e);
      throw e;
    }
  }

  async function add(text: string, ids: string[]) {
    const c = await run(() => syncClient.clubsApi().addComment(clubId, flightKey, text, ids));
    comments = [...comments, c];
    onchange?.(1);
  }

  async function edit(c: ClubComment, text: string, ids: string[]) {
    const changed = await run(() => syncClient.clubsApi().editComment(clubId, c.id, text, ids));
    comments = comments.map((x) => (x.id === c.id ? changed : x));
    topPage = topPage.map((x) => (x.id === c.id ? { ...changed, given: x.given } : x));
    editing = '';
  }

  // The list and the top block show the same comment, so both take the new state.
  function kudos(id: string, given: boolean, count: number) {
    comments = withKudos(comments, id, given, count);
    topPage = withKudos(topPage, id, given, count);
    void refreshTop();
  }

  // A kudos can lift a comment on a page not loaded yet into the top, so the first page sends the top again.
  async function refreshTop() {
    const mine = ++topStamp;
    try {
      const page = await syncClient.clubsApi().listComments(clubId, flightKey, '', 1);
      if (mine === topStamp) topPage = page.top;
    } catch {
      // The kudos itself went through and the block keeps its local ranking.
    }
  }

  async function remove(c: ClubComment) {
    await run(() => syncClient.clubsApi().deleteComment(clubId, c.id));
    comments = comments.filter((x) => x.id !== c.id);
    topPage = topPage.filter((x) => x.id !== c.id);
    onchange?.(-1);
  }

  $effect(() => {
    void [clubId, flightKey];
    comments = [];
    topPage = [];
    topStamp++;
    next = '';
    loaded = false;
    void load();
  });
</script>

<div role="alert">{error}</div>
{#if loaded && !comments.length}<p class="muted">{m.social_comments_empty()}</p>{/if}
{#if next}
  <button class="link older" aria-disabled={busy} onclick={() => busy || void load(next)}>
    {m.social_comments_older()}
  </button>
{/if}
{#snippet author(c: ClubComment)}
  <strong>{c.author ? c.author.name || m.sync_pilot_fallback() : m.social_former_member()}</strong>
{/snippet}

{#snippet count(c: ClubComment)}
  <span
    class="muted"
    role="img"
    aria-label={m.social_comment_kudos_aria({ pilot: c.author?.name || m.social_former_member(), count: c.kudos })}
  >
    ★ {c.kudos}
  </span>
{/snippet}

{#if top.length}
  <section class="top" aria-labelledby={topId}>
    <p class="muted" id={topId}>{m.social_top_comments()}</p>
    <ul>
      {#each top as c (c.id)}
        <li>
          <p class="head">{@render author(c)}{@render count(c)}</p>
          <p class="text">{c.text}</p>
        </li>
      {/each}
    </ul>
  </section>
{/if}
<ul>
  {#each comments as c (c.id)}
    <li>
      <p class="head">
        {@render author(c)}
        <span class="muted">{formatDateTime(c.created.getTime())}</span>
        {#if c.updated}<span class="muted">({m.social_edited()})</span>{/if}
      </p>
      {#if editing === c.id}
        <CommentBox
          {members}
          initial={c.text}
          initialMentionIds={c.mentionIds}
          label={m.social_comment_label()}
          sendLabel={m.social_save()}
          onsubmit={(text, ids) => edit(c, text, ids)}
          oncancel={() => (editing = '')}
        />
      {:else}
        <p class="text">{c.text}</p>
        <p class="actions">
          {#if c.author?.id === self}
            {#if c.kudos}{@render count(c)}{/if}
          {:else}
            <KudosButton
              {clubId}
              commentId={c.id}
              pilot={c.author?.name || m.social_former_member()}
              count={c.kudos}
              given={c.given}
              onerror={(e) => (error = e)}
              onchange={(given, n) => kudos(c.id, given, n)}
            />
          {/if}
          {#if c.author?.id === self}
            <button class="link" disabled={syncClient.readOnly} onclick={() => (editing = c.id)}>
              {m.social_edit()}
            </button>
          {/if}
          {#if canDeleteComment(c, self, role, flightOwner)}
            <button class="link" disabled={syncClient.readOnly} onclick={() => void remove(c).catch(() => {})}>
              {m.social_delete()}
            </button>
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
  .top {
    margin-bottom: var(--space-3);
    padding-left: var(--space-3);
    border-left: 2px solid var(--muted);
  }
  .older {
    margin-bottom: var(--space-3);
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
