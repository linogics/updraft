<script lang="ts">
  import { page } from '$app/state';

  import NavRail from '#lib/components/NavRail.svelte';
  import SideDrawer from '#lib/components/SideDrawer.svelte';
  import TopBar from '#lib/components/TopBar.svelte';
  import { m } from '#lib/paraglide/messages';

  const notFound = $derived(page.status === 404);
</script>

<svelte:head>
  <title>{notFound ? m.error_title_404() : m.error_title()}</title>
</svelte:head>

<div class="page">
  <SideDrawer label={m.home_tools()} bar={topbar}>
    <NavRail view="logbook" />
  </SideDrawer>

  <header class="top">{@render topbar()}</header>

  <main>
    <p class="status">{page.status}</p>
    <h1>{notFound ? m.error_title_404() : m.error_title()}</h1>
    <p>{notFound ? m.error_text_404() : m.error_text()}</p>
    <a class="home" href="/">{m.error_to_logbook()}</a>
  </main>
</div>

{#snippet topbar()}
  <TopBar title={notFound ? m.error_title_404() : m.error_title()} />
{/snippet}

<style>
  .page {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    min-height: 100dvh;
  }
  .page > :global(.drawer) {
    grid-row: 1 / -1;
    grid-column: 1;
  }
  .top {
    grid-column: 2;
    border-bottom: 1px solid var(--border);
  }
  main {
    grid-column: 2;
    display: grid;
    align-content: start;
    justify-items: start;
    gap: var(--space-3);
    padding: var(--space-6);
  }
  main p,
  h1 {
    margin: 0;
  }
  h1 {
    font-family: var(--display);
    font-size: var(--text-lg);
  }
  .status {
    color: var(--muted);
    font: 700 48px/1 var(--display);
  }
  .home {
    display: inline-flex;
    align-items: center;
    min-height: var(--control-h);
    padding: 0 var(--space-4);
    border-radius: var(--radius);
    background: var(--primary);
    color: var(--primary-fg);
    text-decoration: none;
  }
  @media (max-width: 800px) {
    .page {
      grid-template-columns: minmax(0, 1fr);
      min-height: 0;
    }
    .top {
      display: none;
    }
    main {
      grid-column: 1;
      padding: var(--space-5) var(--space-4);
    }
  }
</style>
