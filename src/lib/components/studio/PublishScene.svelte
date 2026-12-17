<script lang="ts">
  import { onMount } from 'svelte';

  import { type PublishedScene, readPublished, writePublished } from '#lib/discover/published';
  import { buildSceneFile, matchPublic, type PilotInfo, sceneHref, trackBox } from '#lib/discover/scene';
  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import type { SceneVisibility, SyncApi } from '#lib/sync/api/http';
  import { syncClient } from '#lib/sync/client.svelte';

  let { studio }: { studio: StudioState } = $props();

  let title = $state('');
  let visibility = $state<SceneVisibility>('unlisted');
  let busy = $state(false);
  let error = $state('');
  let published = $state<PublishedScene[]>([]);

  const server = $derived(syncClient.config?.url ?? '');
  const mine = $derived(published.filter((s) => s.server === server));

  onMount(() => (published = readPublished()));

  /** Flights opened from the discover page already carry public ids. A local flight is looked up by its track. */
  async function publicIds(api: SyncApi): Promise<Map<string, string>> {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- plain data, not UI state
    const ids = new Map<string, string>();
    for (const { source } of studio.flights) {
      if (studio.readOnly) {
        ids.set(source.id, source.id);
        continue;
      }

      const t = new Date(source.fixes[0].t);
      const page = await api.searchFlights(
        {
          takeoff: trackBox(source.fixes),
          months: [t.getUTCMonth() + 1],
          yearFrom: t.getUTCFullYear(),
          yearTo: t.getUTCFullYear()
        },
        '',
        100
      );
      const hit = matchPublic(source.fixes, page.flights);
      if (!hit) throw new Error(m.scene_publish_not_public({ pilot: source.pilot, date: source.date }));

      ids.set(source.id, hit.id);
    }

    return ids;
  }

  async function publish(e: SubmitEvent) {
    e.preventDefault();
    const api = syncClient.discoverApi();
    if (!api || busy) return;

    busy = true;
    error = '';
    try {
      const ids = await publicIds(api);
      const pilots: Record<string, PilotInfo> = Object.fromEntries(
        studio.flights.map(({ source: s }) => [s.id, { pilot: s.pilot, glider: s.glider, site: s.site }])
      );
      const file = buildSceneFile(studio.sceneConfig, studio.cameraTracks, (id) => ids.get(id), pilots);
      const scene = await api.publishScene({
        title: title.trim(),
        visibility,
        data: file as unknown as Record<string, unknown>,
        flightIds: [...ids.values()]
      });
      published = [{ id: scene.id, server, title: scene.title }, ...published];
      writePublished(published);
      title = '';
    } catch (err) {
      error = m.scene_publish_error({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      busy = false;
    }
  }

  async function unpublish(s: PublishedScene) {
    error = '';
    try {
      await syncClient.discoverApi()?.unpublishScene(s.id);
      published = published.filter((x) => x.id !== s.id);
      writePublished(published);
    } catch (err) {
      error = m.scene_publish_error({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  const link = (s: PublishedScene) => sceneHref(location.origin, s.server, s.id);
  const copy = (s: PublishedScene) => void navigator.clipboard?.writeText(link(s)).catch(() => {});
</script>

{#if syncClient.hasDiscover}
  <section class="publish" aria-labelledby="publish-title">
    <h3 id="publish-title">{m.scene_publish()}</h3>
    {#if syncClient.canPublish}
      <form onsubmit={publish}>
        <label>
          {m.scene_title()}
          <input bind:value={title} maxlength="80" autocomplete="off" />
        </label>
        <label>
          {m.visibility_label()}
          <select bind:value={visibility}>
            <option value="unlisted">{m.scene_unlisted()}</option>
            <option value="public">{m.scene_listed()}</option>
          </select>
        </label>
        <button type="submit" disabled={busy || !studio.flights.length || syncClient.readOnly}>
          {busy ? m.scene_publishing() : m.scene_publish()}
        </button>
      </form>
    {:else}
      <p class="hint">{m.scene_publish_signin()}</p>
    {/if}

    {#if error}<p class="error" role="alert">{error}</p>{/if}

    {#if mine.length}
      <ul class="scenes">
        {#each mine as s (s.id)}
          <li>
            <span class="name">{s.title || s.id}</span>
            <input readonly value={link(s)} aria-label={m.scene_link()} onfocus={(e) => e.currentTarget.select()} />
            <button type="button" onclick={() => copy(s)}>{m.scene_copy()}</button>
            <button type="button" onclick={() => void unpublish(s)}>{m.scene_unpublish()}</button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .publish {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-4);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  h3 {
    margin: 0;
    font-size: inherit;
  }
  form,
  .scenes li {
    display: grid;
    gap: var(--space-2);
  }
  label {
    display: grid;
    gap: var(--space-1);
    color: var(--muted);
  }
  .scenes {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .error {
    color: var(--danger, inherit);
  }
</style>
