<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  import { publicStudioHref } from '#lib/discover/scene';
  import { m } from '#lib/paraglide/messages';

  // The studio loads the scene read-only, no account needed. The short link only forwards to it.
  onMount(() => {
    void goto(publicStudioHref({ scene: page.params.id ?? '' }, page.url.searchParams.get('server')), {
      replaceState: true
    });
  });
</script>

<svelte:head>
  <title>{m.studio_title()}</title>
</svelte:head>

<p class="opening" role="status">{m.scene_opening()}</p>

<style>
  .opening {
    padding: var(--space-6);
    color: var(--muted);
  }
</style>
