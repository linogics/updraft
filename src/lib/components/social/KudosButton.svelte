<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { m } from '#lib/paraglide/messages';
  import { syncClient } from '#lib/sync/client.svelte';

  /**
   * The counts come with the club feed or the comment list. The button shows the new state at once and goes back when
   * the call fails. `onchange` reports the state once the server took it. With `commentId` it gives the kudos to that comment instead of the flight.
   */
  let {
    clubId,
    flightKey = '',
    commentId = '',
    pilot,
    count,
    given,
    onerror,
    onchange
  }: {
    clubId: string;
    flightKey?: string;
    commentId?: string;
    pilot: string;
    count: number;
    given: boolean;
    onerror?: (message: string) => void;
    onchange?: (given: boolean, count: number) => void;
  } = $props();

  let shown = $derived({ count, given });
  let busy = $state(false);

  async function toggle() {
    const before = shown;
    const on = !before.given;
    busy = true;
    shown = { given: on, count: Math.max(0, before.count + (on ? 1 : -1)) };

    try {
      const api = syncClient.clubsApi();
      if (commentId) await (on ? api.addCommentKudos(clubId, commentId) : api.removeCommentKudos(clubId, commentId));
      else await (on ? api.addKudos(clubId, flightKey) : api.removeKudos(clubId, flightKey));

      onchange?.(shown.given, shown.count);
    } catch (e) {
      shown = before;
      onerror?.(clubError(e));
    } finally {
      busy = false;
    }
  }
</script>

<button
  class="kudos"
  aria-pressed={shown.given}
  aria-label={(commentId ? m.social_comment_kudos_aria : m.social_kudos_aria)({ pilot, count: shown.count })}
  disabled={busy || syncClient.readOnly}
  onclick={toggle}
>
  <span aria-hidden="true">{shown.given ? '★' : '☆'}</span>
  {shown.count}
</button>

<style>
  .kudos {
    font-variant-numeric: tabular-nums;
  }
</style>
