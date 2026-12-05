<script lang="ts">
  import CircleHelp from '@lucide/svelte/icons/circle-help';
  import Languages from '@lucide/svelte/icons/languages';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Minimize from '@lucide/svelte/icons/minimize';
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';

  import { HELP_URL } from '#lib/config';
  import { m } from '#lib/paraglide/messages';
  import { getLocale, type Locale, setLocale } from '#lib/paraglide/runtime';
  import { historyShortcut } from '#lib/state/history.svelte';
  import { shortcutPage, shortcutsFor } from '#lib/ui/shortcuts';

  import Logo from './Logo.svelte';
  import Popover from './Popover.svelte';

  let {
    title,
    center,
    actions,
    compact = false
  }: {
    title: string;
    center?: Snippet;
    actions?: Snippet;
    /** On a phone, drop the logo and title so the controls share one row. The menu drawer shows both. */
    compact?: boolean;
  } = $props();

  // Each language is named in itself.
  const LOCALES: { id: Locale; name: string }[] = [
    { id: 'en', name: 'English' },
    { id: 'de', name: 'Deutsch' },
    { id: 'fr', name: 'Français' }
  ];

  const shortcuts = $derived(shortcutsFor(shortcutPage(page.route.id), historyShortcut(false), historyShortcut(true)));

  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;
  let fullscreen = $state(false);
  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  }
</script>

<svelte:document onfullscreenchange={() => (fullscreen = !!document.fullscreenElement)} />

<div class="topbar" class:compact>
  <div class="start">
    <span class="logo"><Logo /></span>
    <span class="title">{title}</span>
  </div>

  {#if center}<div class="center">{@render center()}</div>{/if}

  <div class="end">
    {@render actions?.()}

    <Popover label={m.lang_label()}>
      {#snippet icon()}<Languages size={16} aria-hidden="true" />{/snippet}
      <ul class="locales">
        {#each LOCALES as l (l.id)}
          <li>
            <!-- setLocale saves the choice and reloads. -->
            <button type="button" aria-current={getLocale() === l.id} onclick={() => setLocale(l.id)}>{l.name}</button>
          </li>
        {/each}
      </ul>
    </Popover>

    <Popover label={m.home_help()}>
      {#snippet icon()}<CircleHelp size={16} aria-hidden="true" />{/snippet}
      <div class="help">
        <h2>{m.help_shortcuts()}</h2>
        <dl>
          {#each shortcuts as s (s.keys)}
            <dt><kbd>{s.keys}</kbd></dt>
            <dd>{s.label()}</dd>
          {/each}
        </dl>
        <a href={HELP_URL} target="_blank" rel="noreferrer">{m.help_full()}</a>
      </div>
    </Popover>

    {#if canFullscreen}
      <button
        onclick={toggleFullscreen}
        aria-pressed={fullscreen}
        aria-label={fullscreen ? m.toolbar_exit_fullscreen() : m.toolbar_fullscreen()}
        title={fullscreen ? m.toolbar_exit_fullscreen() : m.toolbar_fullscreen()}
      >
        {#if fullscreen}<Minimize size={16} aria-hidden="true" />{:else}<Maximize size={16} aria-hidden="true" />{/if}
      </button>
    {/if}
  </div>
</div>

<style>
  .topbar {
    display: grid;
    flex: 1;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-2) var(--space-3);
  }
  .start {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    justify-self: start;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
    font-size: var(--text-md);
  }
  /* The nav rail carries the logo on wide screens. */
  @media (min-width: 801px) {
    .logo,
    .title::before {
      display: none;
    }
  }
  .title::before {
    content: '/';
    margin-inline-end: var(--space-3);
    color: var(--border-hi);
  }
  .center {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-3);
  }
  .end {
    display: flex;
    grid-column: 3;
    justify-self: end;
    gap: var(--space-2);
  }
  /* Narrow screens stack the three parts. Flex wrapping moves a wide button row below the title instead of over it. */
  @media (max-width: 1099px) {
    .topbar {
      display: flex;
      flex-wrap: wrap;
    }
    .start {
      flex: 1 1 7rem;
    }
    .end {
      flex: 0 0 auto;
      flex-wrap: wrap;
      max-width: 100%;
      margin-inline-start: auto;
    }
    .center {
      flex-basis: 100%;
      order: 3;
    }
  }
  @media (max-width: 800px) {
    .compact .start {
      display: none;
    }
    .compact .end {
      gap: var(--space-1);
    }
    .compact .center {
      flex: 1 1 0;
      flex-basis: auto;
      order: 0;
      flex-wrap: nowrap;
      justify-content: flex-start;
    }
  }
  .help {
    display: grid;
    gap: var(--space-3);
    min-width: 260px;
  }
  .help h2 {
    margin: 0;
    font-size: var(--text-md);
  }
  .help dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2) var(--space-4);
    margin: 0;
  }
  .help dd {
    margin: 0;
    color: var(--muted);
  }
  .help kbd {
    padding: 1px var(--space-2);
    border: 1px solid var(--border-hi);
    border-radius: var(--radius);
    font: inherit;
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  .locales {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .locales button {
    width: 100%;
    text-align: left;
  }
  .locales button[aria-current='true'] {
    background: var(--primary-dim);
    border-color: var(--primary);
    color: var(--primary-hi);
  }
</style>
