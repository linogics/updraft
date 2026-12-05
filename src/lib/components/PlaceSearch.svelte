<script lang="ts">
  import { type Map as MapLibreMap, Marker } from 'maplibre-gl';
  import { onDestroy } from 'svelte';

  import { announce } from '#lib/components/studio/panelActions.svelte';
  import { matchSites, type Place, placeView, searchPlaces, siteEntries, type SiteEntry } from '#lib/map/placeSearch';
  import { m } from '#lib/paraglide/messages';
  import { getLocale } from '#lib/paraglide/runtime';
  import { flightRepository } from '#lib/storage';

  let { map }: { map: MapLibreMap } = $props();

  type Option = { kind: 'site'; site: SiteEntry } | { kind: 'place'; place: Place };

  let query = $state('');
  let sites = $state<Option[]>([]);
  let places = $state<Option[]>([]);
  let open = $state(false);
  let active = $state(-1);
  let known: SiteEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: AbortController | undefined;
  let pulse: Marker | undefined;
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  const listId = 'place-search-list';

  const options = $derived([...sites, ...places]);
  const optionId = (i: number) => `place-search-opt-${i}`;

  async function loadSites() {
    try {
      known = siteEntries(await flightRepository.list());
    } catch {
      known = [];
    }
  }

  function reset() {
    clearTimeout(timer);
    abort?.abort();
    sites = [];
    places = [];
    active = -1;
  }

  function oninput() {
    reset();
    const q = query.trim();
    if (q.length < 2) {
      open = false;
      return;
    }

    sites = matchSites(known, q).map((site) => ({ kind: 'site', site }));
    open = true;
    timer = setTimeout(() => void run(q), 400);
  }

  async function run(q: string) {
    const ctl = new AbortController();
    abort = ctl;
    try {
      places = (await searchPlaces(q, getLocale(), ctl.signal)).map((place) => ({ kind: 'place', place }));
    } catch {
      // Offline or blocked: keep the site results.
      if (ctl.signal.aborted) return;
    }

    announce(options.length ? m.place_search_count({ count: options.length }) : m.place_search_none());
  }

  function clearPulse() {
    clearTimeout(pulseTimer);
    pulse?.remove();
    pulse = undefined;
  }

  function showPulse(center: [number, number]) {
    clearPulse();
    const el = document.createElement('div');
    el.className = 'place-pulse';
    pulse = new Marker({ element: el }).setLngLat(center).addTo(map);
    pulseTimer = setTimeout(clearPulse, 3000);
  }

  async function pick(o: Option) {
    open = false;
    if (o.kind === 'site') {
      try {
        const fix = (await flightRepository.get(o.site.id))?.fixes[0];
        if (fix) {
          const center: [number, number] = [fix.lon, fix.lat];
          map.flyTo({ center, zoom: 13 });
          showPulse(center);
        }
      } catch {
        // The flight is gone: nothing to show.
      }

      return;
    }

    const view = placeView(map, o.place);
    map.flyTo(view);
    showPulse(view.center);
  }

  function onkeydown(e: KeyboardEvent) {
    const n = options.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!n) return;
      e.preventDefault();
      open = true;
      active = ((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n + 1) % (n + 1)) - 1;
    } else if (e.key === 'Enter' && open && active >= 0) {
      e.preventDefault();
      void pick(options[active]);
    } else if (e.key === 'Escape') {
      if (open) open = false;
      else {
        query = '';
        reset();
      }
    }
  }

  onDestroy(() => {
    reset();
    clearPulse();
  });
</script>

<search class="place-search">
  <input
    type="search"
    role="combobox"
    aria-label={m.place_search_label()}
    aria-expanded={open && options.length > 0}
    aria-controls={listId}
    aria-autocomplete="list"
    aria-activedescendant={active >= 0 ? optionId(active) : undefined}
    autocomplete="off"
    autocorrect="off"
    autocapitalize="none"
    spellcheck="false"
    placeholder={m.place_search_placeholder()}
    bind:value={query}
    {oninput}
    {onkeydown}
    onfocus={() => {
      void loadSites();
      if (options.length) open = true;
    }}
    onblur={() => (open = false)}
  />
  <ul id={listId} role="listbox" aria-label={m.place_search_label()} hidden={!open || !options.length}>
    {#each options as o, i (i)}
      {#if i === 0 || options[i - 1].kind !== o.kind}
        <li role="presentation" class="head">{o.kind === 'site' ? m.place_search_sites() : m.place_search_places()}</li>
      {/if}
      <!-- pointerdown keeps focus in the input, so blur does not close the list before the pick. -->
      <li
        id={optionId(i)}
        role="option"
        aria-selected={i === active}
        class:active={i === active}
        onpointerdown={(e) => {
          e.preventDefault();
          void pick(o);
        }}
      >
        {#if o.kind === 'site'}
          {o.site.name}
        {:else}
          {o.place.name}
          {#if o.place.detail}<small>{o.place.detail}</small>{/if}
        {/if}
      </li>
    {/each}
  </ul>
</search>

<style>
  .place-search {
    position: absolute;
    top: var(--space-3, 12px);
    left: var(--space-3, 12px);
    z-index: 2;
    width: min(320px, calc(100% - 80px));
  }
  input {
    width: 100%;
    box-sizing: border-box;
    min-height: 36px;
    padding: 0 var(--space-3, var(--space-3));
    color: var(--text);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.4);
  }
  ul {
    margin: var(--space-1, var(--space-1)) 0 0;
    padding: 0;
    list-style: none;
    max-height: 50vh;
    overflow-y: auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.4);
  }
  ul[hidden] {
    display: none;
  }
  li {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 36px;
    padding: var(--space-1) var(--space-3, var(--space-3));
    color: var(--text);
    cursor: pointer;
  }
  li.head {
    min-height: 0;
    padding-block: var(--space-2) var(--space-half);
    color: var(--muted);
    font-size: var(--text-xs, 12px);
    text-transform: uppercase;
    cursor: default;
  }
  li.active,
  li[role='option']:hover {
    background: var(--surface-2);
  }
  small {
    color: var(--muted);
  }
  @media (pointer: coarse) {
    input,
    li[role='option'] {
      min-height: 44px;
    }
  }

  /* The marker element lives outside this component, so the rules must be global. */
  :global(.place-pulse) {
    width: 20px;
    height: 20px;
    border: 2px solid var(--primary);
    border-radius: 50%;
    background: color-mix(in srgb, var(--primary) 30%, transparent);
    pointer-events: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(.place-pulse) {
      animation: place-pulse 1s ease-out infinite;
    }
  }
  @keyframes place-pulse {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 60%, transparent);
    }
    to {
      box-shadow: 0 0 0 24px transparent;
    }
  }
</style>
