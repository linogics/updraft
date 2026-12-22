<script lang="ts">
  import type { ClubStats } from '@linogics/updraft-analysis/club/stats';

  import { clubStudioHref } from '#lib/club';
  import { clubError } from '#lib/club/errors';
  import { communityClient as api } from '#lib/community/api';
  import type { patchItem } from '#lib/community/feed';
  import { HIGHLIGHT_LABEL } from '#lib/community/labels';
  import ClubComments from '#lib/components/social/ClubComments.svelte';
  import KudosButton from '#lib/components/social/KudosButton.svelte';
  import { publicStudioHref } from '#lib/discover/scene';
  import { m } from '#lib/paraglide/messages';
  import { unitPrefs } from '#lib/state/units.svelte';
  import type { ClubComment, FeedItem } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDate, formatDateTime } from '#lib/ui/format';
  import { formatDistance } from '#lib/ui/units';

  /**
   * One public or club flight with its pilot, highlights, kudos and comments. The parent owns the list, the card
   * reports changes.
   */
  let {
    item,
    followed,
    ownPilotId,
    onpatch,
    onfollow,
    onblock,
    onnotice
  }: {
    item: FeedItem;
    followed: boolean;
    /** The pilot id of the signed in pilot, empty without a public profile. */
    ownPilotId: string;
    onpatch: (patch: Parameters<typeof patchItem>[2]) => void;
    onfollow: (pilot: { id: string; name: string }, on: boolean) => Promise<void>;
    onblock: (pilot: { id: string; name: string }) => Promise<void>;
    onnotice: (text: string) => void;
  } = $props();

  const f = $derived(item.flight);
  const club = $derived(item.club);
  // mergePage drops a club flight with a bad summary.
  const stats = $derived(club?.flight.summary as ClubStats | undefined);
  const shown = $derived(
    f
      ? {
          date: new Date(f.takeoffTime).toISOString().slice(0, 10),
          site: f.site || (typeof f.summary?.site === 'string' ? f.summary.site : ''),
          km: f.distanceKm,
          glider: f.gliderClass,
          track: f.hasTrack ? publicStudioHref({ flights: [f.id] }, null) : ''
        }
      : {
          date: stats!.date,
          site: stats!.site ?? '',
          km: stats!.freeDistanceKm,
          glider: stats!.glider ?? '',
          track: club!.flight.hasTrack ? clubStudioHref(club!.id, club!.flight.key) : ''
        }
  );
  const name = $derived(item.pilot?.name || m.community_anonymous());
  const signedIn = $derived(!!syncClient.session && !syncClient.readOnly);
  const self = $derived(syncClient.userId);

  let error = $state('');
  let busy = $state(false);
  let open = $state(false);
  let comments = $state.raw<ClubComment[]>([]);
  let next = $state('');
  let draft = $state('');
  let reporting = $state(false);
  let reason = $state('');
  let members = $state.raw<{ id: string; name: string }[]>([]);
  const role = $derived(syncClient.clubs.find((c) => c.id === club?.id)?.role ?? 'member');
  const uid = $props.id();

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

  const kudos = () =>
    run(async () => {
      const on = !item.given;
      await (on ? api().addFlightKudos(f!.id) : api().removeFlightKudos(f!.id));
      onpatch({ given: on, kudos: Math.max(0, item.kudos + (on ? 1 : -1)) });
    });

  async function loadComments(token = '') {
    await run(async () => {
      const page = await api().listFlightComments(f!.id, token);
      comments = token ? [...comments, ...page.items] : page.items;
      next = page.next;
    });
  }

  function toggleComments() {
    open = !open;
    if (!open) return;

    // The mention list is optional, so a failed call only leaves it empty.
    if (club) {
      syncClient
        .clubsApi()
        .listMembers(club.id)
        .then(
          (list) => (members = list.map((x) => ({ id: x.id, name: x.name }))),
          () => (members = [])
        );
    } else if (!comments.length) void loadComments();
  }

  const send = (e: SubmitEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return Promise.resolve();

    return run(async () => {
      const c = await api().addFlightComment(f!.id, text);
      comments = [c, ...comments];
      draft = '';
      onpatch({ comments: item.comments + 1 });
    });
  };

  const remove = (id: string) =>
    run(async () => {
      await api().deleteFlightComment(id);
      comments = comments.filter((c) => c.id !== id);
      onpatch({ comments: Math.max(0, item.comments - 1) });
    });

  const report = (e: SubmitEvent) => {
    e.preventDefault();
    return run(async () => {
      await syncClient.discoverApi()?.report({ flight: f!.id }, reason.trim());
      reporting = false;
      reason = '';
      onnotice(m.discover_reported());
    });
  };
</script>

<article class="card" aria-labelledby="{uid}-t">
  <header>
    <h3 id="{uid}-t">
      {name}
      {#if item.pilot && signedIn}
        {@const pilot = item.pilot}
        <button
          type="button"
          class="link"
          aria-pressed={followed}
          aria-label={(followed ? m.community_unfollow : m.community_follow)({ pilot: pilot.name })}
          disabled={busy}
          onclick={() => void run(() => onfollow(pilot, !followed))}
        >
          {followed ? '✓' : '+'}
        </button>
      {/if}
    </h3>
    <span class="muted">
      {formatDate(shown.date)}
      {#if shown.site}· {shown.site}{/if}
      · {formatDistance(shown.km * 1000, unitPrefs.units)}
      {#if shown.glider}· {shown.glider}{/if}
    </span>
  </header>

  {#if club}
    <ul class="chips" aria-label={m.community_club_flight()}>
      <li>{club.name}</li>
    </ul>
  {/if}

  {#if item.highlights.length}
    <ul class="chips" aria-label={m.community_tab_highlights()}>
      {#each item.highlights as h (h)}<li>{HIGHLIGHT_LABEL[h]()}</li>{/each}
    </ul>
  {/if}

  <div class="actions">
    {#if !club}
      <button
        type="button"
        aria-pressed={item.given}
        aria-label={m.social_kudos_aria({ pilot: name, count: item.kudos })}
        disabled={busy || !signedIn}
        onclick={() => void kudos()}
      >
        <span aria-hidden="true">{item.given ? '★' : '☆'}</span>
        {item.kudos}
      </button>
      <button type="button" aria-expanded={open} aria-controls="{uid}-c" onclick={toggleComments}>
        {m.community_comments_toggle({ count: item.comments })}
      </button>
    {:else if syncClient.hasSocial}
      <KudosButton
        clubId={club.id}
        flightKey={club.flight.key}
        pilot={name}
        count={item.kudos}
        given={item.given}
        onerror={(e) => (error = e)}
        onchange={(given, kudos) => {
          error = '';
          onpatch({ given, kudos });
        }}
      />
      <button type="button" aria-expanded={open} aria-controls="{uid}-c" onclick={toggleComments}>
        {m.community_comments_toggle({ count: item.comments })}
      </button>
    {/if}
    {#if shown.track}<a href={shown.track}>{m.community_open_track()}</a>{/if}
    {#if signedIn}
      {#if f}
        <button type="button" onclick={() => (reporting = !reporting)}>{m.discover_report()}</button>
      {/if}
      {#if item.pilot}
        {@const pilot = item.pilot}
        <button type="button" disabled={busy} onclick={() => void run(() => onblock(pilot))}>
          {m.community_block({ pilot: pilot.name })}
        </button>
      {/if}
    {/if}
  </div>

  {#if reporting}
    <form class="stack" onsubmit={report} aria-label={m.discover_report()}>
      <label>
        {m.discover_report_reason()}
        <textarea rows="2" maxlength="500" required bind:value={reason}></textarea>
      </label>
      <div class="actions">
        <button type="submit" disabled={busy}>{m.discover_report_send()}</button>
        <button type="button" onclick={() => (reporting = false)}>{m.common_cancel()}</button>
      </div>
    </form>
  {/if}

  {#if open && club}
    <div id="{uid}-c">
      <ClubComments
        clubId={club.id}
        flightKey={club.flight.key}
        {role}
        flightOwner={club.flight.mine}
        {members}
        onchange={(delta) => onpatch({ comments: Math.max(0, item.comments + delta) })}
      />
    </div>
  {:else if open}
    <div id="{uid}-c" class="stack">
      {#if signedIn}
        <form class="stack" onsubmit={send}>
          <label>
            {m.community_comment_label()}
            <textarea rows="2" maxlength="2000" bind:value={draft}></textarea>
          </label>
          <button type="submit" disabled={busy || !draft.trim()}>{m.community_comment_send()}</button>
        </form>
      {/if}
      {#if !comments.length && !busy}<p class="muted">{m.community_comments_none()}</p>{/if}
      <ul class="comments">
        {#each comments as c (c.id)}
          <li>
            <strong>{c.author?.name || m.community_anonymous()}</strong>
            <span class="muted">{formatDateTime(c.created.getTime())}</span>
            <p>{c.text}</p>
            {#if signedIn && (c.author?.id === self || (!!ownPilotId && f!.pilotId === ownPilotId))}
              <button type="button" disabled={busy} onclick={() => void remove(c.id)}>
                {m.community_comment_delete()}
              </button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if next}
        <button type="button" disabled={busy} onclick={() => void loadComments(next)}>{m.community_more()}</button>
      {/if}
    </div>
  {/if}

  <p role="alert" class="error">{error}</p>
</article>

<style>
  .card {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    font-size: 1em;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .muted {
    color: var(--muted);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .chips li {
    padding: 0 var(--space-2);
    border: 1px solid var(--accent, currentColor);
    border-radius: 999px;
    font-size: 0.85em;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .stack {
    display: grid;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .comments {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .comments p {
    margin: 0;
    white-space: pre-wrap;
  }
  .error {
    margin: 0;
    color: var(--danger);
  }
  .error:empty {
    display: none;
  }
  .link {
    min-width: 2.75rem;
    min-height: 2.75rem;
  }
</style>
