<script lang="ts">
  import { inviteLink } from '#lib/club';
  import { clubError } from '#lib/club/errors';
  import { localDate } from '#lib/domain/formats/common';
  import { m } from '#lib/paraglide/messages';
  import type { Club, Invite } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';
  import { formatDate } from '#lib/ui/format';

  let { club }: { club: Club } = $props();

  let link = $state('');
  let expires = $state.raw<Date | null>(null);
  let canvas = $state<HTMLCanvasElement>();
  let note = $state('');
  let error = $state('');
  let busy = $state(false);
  let days = $state(7);
  let open = $state.raw<Invite[]>([]);

  const date = (d: Date) => formatDate(localDate(d.getTime()));

  async function refresh() {
    try {
      open = await syncClient.clubsApi().listInvites(club.id);
    } catch (e) {
      error = clubError(e);
    }
  }

  async function revoke(id: string) {
    if (!confirm(m.club_invite_revoke_confirm())) return;

    error = '';

    try {
      await syncClient.clubsApi().revokeInvite(club.id, id);
      await refresh();
    } catch (e) {
      error = clubError(e);
    }
  }

  async function create() {
    busy = true;
    error = '';
    note = '';

    try {
      const invite = await syncClient.clubsApi().createInvite(club.id, days);
      link = inviteLink(location.origin, invite.token);
      expires = invite.expires;
      await refresh();
    } catch (e) {
      error = clubError(e);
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
    void refresh();
  });

  $effect(() => {
    const target = canvas;
    const text = link;
    if (!target || !text) return;

    void import('#lib/qr/encode').then(({ drawQr }) => drawQr(target, text)).catch(() => (error = m.task_qr_big()));
  });
</script>

<section aria-labelledby="club-invite">
  <h2 id="club-invite">{m.club_invite()}</h2>
  <div class="row">
    <label class="inline">
      {m.club_invite_lifetime()}
      <select bind:value={days}>
        <option value={1}>{m.club_invite_1d()}</option>
        <option value={7}>{m.club_invite_7d()}</option>
        <option value={30}>{m.club_invite_30d()}</option>
      </select>
    </label>
    <button type="button" disabled={busy || syncClient.readOnly} onclick={create}>{m.club_invite_create()}</button>
  </div>
  {#if link}
    <div class="out">
      <canvas bind:this={canvas} aria-label={m.club_invite_qr()}>{m.club_invite_qr()}</canvas>
      <div class="text">
        <label>{m.club_invite()} <input readonly value={link} onfocus={(e) => e.currentTarget.select()} /></label>
        <div class="row">
          <button type="button" onclick={copy}>{m.club_invite_copy()}</button>
          {#if expires}
            <span class="muted">
              {m.club_invite_expires({ date: date(expires) })}
            </span>
          {/if}
        </div>
        <p class="muted" role="status">{note}</p>
      </div>
    </div>
  {/if}
  {#if open.length}
    <h3>{m.club_invite_open()}</h3>
    <ul>
      {#each open as i (i.id)}
        <li>
          <span>{i.expires ? m.club_invite_expires({ date: date(i.expires) }) : ''}</span>
          <button
            type="button"
            disabled={syncClient.readOnly}
            aria-label={i.expires ? `${m.club_invite_revoke()}: ${date(i.expires)}` : undefined}
            onclick={() => revoke(i.id)}
          >
            {m.club_invite_revoke()}
          </button>
        </li>
      {/each}
    </ul>
    <p class="muted">{m.club_invite_hint()}</p>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  h2 {
    margin: 0 0 var(--space-2);
    font: 600 18px/1.1 var(--display);
  }
  h3 {
    margin: var(--space-3) 0 var(--space-2);
    font: 600 var(--text-sm) / 1.1 var(--display);
  }
  ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .inline {
    display: flex;
    align-items: center;
    gap: var(--space-2);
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
    gap: var(--space-half);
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
