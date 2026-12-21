<script lang="ts">
  import { clubError } from '#lib/club/errors';
  import { matrixOf, setEntry, vapidKey } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';
  import type { ChannelName, NotificationKindName, SettingsData } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  let data = $state.raw<SettingsData | null>(null);
  let error = $state('');
  let busy = $state(false);
  let subscribed = $state(false);
  const matrix = $derived(data ? matrixOf(data) : null);
  const supported = $derived(
    typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && !!syncClient.pushKey
  );

  const KINDS: Record<NotificationKindName, () => string> = {
    flight_shared: () => m.social_kind_flight_shared(),
    comment: () => m.social_kind_comment(),
    mention: () => m.social_kind_mention(),
    application: () => m.social_kind_application(),
    kudos: () => '',
    announcement: () => m.social_kind_announcement(),
    event: () => m.social_kind_event(),
    glider_check: () => m.social_kind_glider_check()
  };
  const CHANNELS: Record<ChannelName, () => string> = {
    push: () => m.social_channel_push(),
    email: () => m.social_channel_email()
  };

  async function toggle(kind: NotificationKindName, channel: ChannelName, enabled: boolean) {
    if (!data) return;

    error = '';
    const before = data;
    data = setEntry(data, kind, channel, enabled);

    try {
      await syncClient.clubsApi().updateNotificationSettings([{ kind, channel, enabled }]);
    } catch (e) {
      data = before;
      error = m.social_error({ error: clubError(e) });
    }
  }

  async function setPush(on: boolean, box: HTMLInputElement) {
    error = '';
    busy = true;

    try {
      const reg = await navigator.serviceWorker.ready;
      const api = syncClient.clubsApi();

      if (on) {
        // Asked here, on the click, because a page that asks on load gets blocked.
        if ((await Notification.requestPermission()) !== 'granted') {
          error = m.social_push_denied();
          return;
        }

        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKey(syncClient.pushKey)
        });

        try {
          const { p256dh = '', auth = '' } = sub.toJSON().keys ?? {};
          await api.registerPush(sub.endpoint, p256dh, auth);
        } catch (e) {
          // The server does not know this subscription, so the browser must not keep it.
          await sub.unsubscribe().catch(() => {});
          throw e;
        }
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await api.unregisterPush(sub.endpoint);
          await sub.unsubscribe();
        }
      }

      subscribed = on;
    } catch (e) {
      error = m.social_error({ error: clubError(e) });
    } finally {
      busy = false;
      // The box shows what the browser really has, whatever the click tried.
      box.checked = subscribed;
    }
  }

  $effect(() => {
    if (!syncClient.hasNotifications) return;

    let current = true;
    void syncClient
      .clubsApi()
      .getNotificationSettings()
      .then(
        (d) => current && (data = d),
        (e) => current && (error = m.social_error({ error: clubError(e) }))
      );

    if (supported) {
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then(
          (sub) => current && (subscribed = !!sub),
          () => {}
        );
    }

    return () => (current = false);
  });
</script>

{#if matrix?.channels.length}
  <section aria-labelledby="notif-settings">
    <h3 id="notif-settings">{m.social_settings_title()}</h3>
    <p class="muted">{m.social_settings_note()}</p>
    <table>
      <thead>
        <tr>
          <th scope="col">{m.social_kind()}</th>
          {#each matrix.channels as c (c)}<th scope="col">{CHANNELS[c]()}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each matrix.rows as row (row.kind)}
          <tr>
            <th scope="row">{KINDS[row.kind]()}</th>
            {#each matrix.channels as c (c)}
              <td>
                <input
                  type="checkbox"
                  aria-label="{KINDS[row.kind]()}, {CHANNELS[c]()}"
                  checked={row.enabled[c]}
                  disabled={syncClient.readOnly}
                  onchange={(e) => toggle(row.kind, c, e.currentTarget.checked)}
                />
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
    {#if supported}
      <label class="push">
        <input
          type="checkbox"
          checked={subscribed}
          disabled={busy || syncClient.readOnly}
          onchange={(e) => setPush(e.currentTarget.checked, e.currentTarget)}
        />
        {m.social_push_label()}
      </label>
    {/if}
    <div role="alert">{error}</div>
  </section>
{:else if error}
  <div role="alert">{error}</div>
{/if}

<style>
  section {
    display: grid;
    gap: var(--space-2);
  }
  h3 {
    margin: 0;
  }
  .muted {
    margin: 0;
    color: var(--muted);
  }
  th {
    text-align: left;
    font-weight: 500;
  }
  .push {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  [role='alert'] {
    color: var(--danger);
  }
  [role='alert']:empty {
    display: none;
  }
</style>
