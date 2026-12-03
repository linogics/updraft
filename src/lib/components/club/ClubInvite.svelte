<script lang="ts">
  import { inviteLink } from '#lib/club';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import type { Club } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  let { club }: { club: Club } = $props();

  let link = $state('');
  let expires = $state.raw<Date | null>(null);
  let canvas = $state<HTMLCanvasElement>();
  let note = $state('');
  let error = $state('');
  let busy = $state(false);

  async function create() {
    busy = true;
    error = '';
    note = '';

    try {
      const invite = await syncClient.clubsApi().createInvite(club.id);
      link = inviteLink(location.origin, invite.token);
      expires = invite.expires;
    } catch (e) {
      error = m.club_action_error({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      note = m.club_invite_copied();
    } catch {
      // The link stays selectable in the field, so a refused clipboard costs nothing.
      note = '';
    }
  }

  $effect(() => {
    const target = canvas;
    const text = link;
    if (!target || !text) return;

    void import('#lib/qr/encode').then(({ drawQr }) => drawQr(target, text)).catch(() => (error = m.task_qr_big()));
  });
</script>

<section aria-labelledby="club-invite">
  <h2 id="club-invite">{m.club_invite()}</h2>
  <button type="button" disabled={busy || syncClient.readOnly} onclick={create}>{m.club_invite_create()}</button>
  {#if link}
    <div class="out">
      <canvas bind:this={canvas} aria-label={m.club_invite_qr()}>{m.club_invite_qr()}</canvas>
      <div class="text">
        <label>{m.club_invite()} <input readonly value={link} onfocus={(e) => e.currentTarget.select()} /></label>
        <div class="row">
          <button type="button" onclick={copy}>{m.club_invite_copy()}</button>
          {#if expires}
            <span class="muted">
              {m.club_invite_expires({
                date: new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(expires)
              })}
            </span>
          {/if}
        </div>
        <p class="muted" role="status">{note}</p>
      </div>
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  .out {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  canvas {
    width: 160px;
    height: 160px;
  }
  .text {
    display: grid;
    flex: 1 1 16em;
    align-content: start;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: 2px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .error {
    margin-top: var(--space-2);
    color: var(--danger);
  }
</style>
