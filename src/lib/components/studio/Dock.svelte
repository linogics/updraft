<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import type { Snippet } from 'svelte';

  import { m } from '#lib/paraglide/messages';
  import type { StudioState } from '#lib/state/studio.svelte';
  import { studioLayout } from '#lib/state/studioLayout.svelte';
  import { type Dock, DOCK_LABELS, DOCKS, type PanelDef } from '#lib/studio/panels';
  import { panelById } from '#lib/studio/registry.svelte';

  import Menu from '../Menu.svelte';
  import { movePanel, panelMenuId, removePanel } from './panelActions.svelte';
  import { drag, liftStyle, startDrag } from './panelDrag.svelte';
  import PanelHost from './PanelHost.svelte';
  import PanelStatusBadge from './PanelStatusBadge.svelte';

  /** Side docks stack their panels, the bottom dock shows one at a time behind tabs, next to `lead`. */
  let { dock, studio, ids, lead }: { dock: Dock; studio: StudioState; ids: string[]; lead?: Snippet } = $props();

  // Plugin ids hold a colon, which is not valid in a CSS identifier.
  const viewName = (id: string) => `panel-${id.replace(':', '-')}`;
  const panels = $derived(ids.map(panelById).filter((p): p is PanelDef => !!p));
  const open = $derived(studioLayout.value.open[dock]);
  const active = $derived(panels.find((p) => p.id === studioLayout.activeTab));
  const marker = $derived(drag.dock === dock ? drag.marker : null);
  const sideLabel = $derived(dock === 'left' ? m.studio_outliner() : m.studio_side_panel());
</script>

{#snippet grip()}
  <GripVertical size={14} aria-hidden="true" />
{/snippet}

<!-- Keeps the lifted panel's place, so nothing jumps while it is dragged. -->
{#snippet slot()}
  <div class="slot" style:width="{drag.rect.width}px" style:height="{drag.rect.height}px" aria-hidden="true"></div>
{/snippet}

{#snippet actions(p: PanelDef, i: number)}
  {@const back = dock === 'bottom' ? m.panel_move_left() : m.panel_move_up()}
  {@const forward = dock === 'bottom' ? m.panel_move_right() : m.panel_move_down()}
  <Menu label={m.panel_actions({ title: p.title() })} triggerId={panelMenuId(p.id)}>
    <button type="button" disabled={i === 0} onclick={() => movePanel(p.id, dock, i - 1)}>{back}</button>
    <button type="button" disabled={i === panels.length - 1} onclick={() => movePanel(p.id, dock, i + 1)}>
      {forward}
    </button>
    {#each p.pinned ? [] : DOCKS.filter((d) => d !== dock) as d (d)}
      <button type="button" onclick={() => movePanel(p.id, d, Infinity)}>
        {m.panel_move_to_dock({ dock: DOCK_LABELS[d]() })}
      </button>
    {/each}
    <hr />
    <button type="button" onclick={() => removePanel(p.id)}>{m.panel_remove()}</button>
  </Menu>
{/snippet}

{#if dock === 'bottom'}
  <div
    class="transport"
    data-dock={panels.length && open ? dock : undefined}
    data-drop={marker ? '' : undefined}
    style:--drop-x={marker && `${marker.x}px`}
    style:--drop-y={marker && `${marker.y}px`}
    style:--drop-w={marker && `${marker.w}px`}
  >
    {@render lead?.()}
    {#if panels.length}
      <div class="tabs" role="tablist" aria-label={m.studio_bottom_panel()} hidden={!open} data-items>
        {#each panels as p, i (p.id)}
          {#if drag.id === p.id}{@render slot()}{/if}
          <div
            class="tab"
            role="presentation"
            data-panel={p.id}
            data-lifted={drag.id === p.id ? '' : undefined}
            style={liftStyle(p.id)}
            style:view-transition-name={viewName(p.id)}
          >
            <button
              role="tab"
              id="tab-{p.id}"
              aria-selected={active?.id === p.id}
              aria-controls="bottom-panel"
              onclick={() => studioLayout.setTab(p.id)}
              onpointerdown={(e) => startDrag(e, p.id)}
            >
              {@render grip()}
              {p.title()}
            </button>
            <PanelStatusBadge id={p.id} />
            {@render actions(p, i)}
          </div>
        {/each}
      </div>
    {/if}
  </div>
  {#if active}
    <div class="chart" id="bottom-panel" role="tabpanel" aria-labelledby="tab-{active.id}" hidden={!open}>
      {#key active.id}<PanelHost panel={active} {studio} />{/key}
    </div>
  {/if}
{:else if panels.length}
  <svelte:element
    this={dock === 'left' ? 'nav' : 'aside'}
    class="side"
    aria-label={sideLabel}
    hidden={!open}
    data-dock={dock}
    data-items
    data-drop={marker ? '' : undefined}
    style:--drop-x={marker && `${marker.x}px`}
    style:--drop-y={marker && `${marker.y}px`}
    style:--drop-w={marker && `${marker.w}px`}
    style:grid-area={dock === 'left' ? 'outliner' : 'aside'}
  >
    {#each panels as p, i (p.id)}
      {@const collapsed = studioLayout.value.collapsed.includes(p.id)}
      {#if drag.id === p.id}{@render slot()}{/if}
      <section
        class:folded={collapsed}
        aria-labelledby="panel-title-{p.id}"
        data-panel={p.id}
        data-lifted={drag.id === p.id ? '' : undefined}
        style={liftStyle(p.id)}
        style:view-transition-name={viewName(p.id)}
      >
        <header>
          <button
            type="button"
            class="grip ghost"
            tabindex="-1"
            aria-label={m.panel_drag({ title: p.title() })}
            onpointerdown={(e) => startDrag(e, p.id)}
          >
            {@render grip()}
          </button>
          <h3 id="panel-title-{p.id}">
            <button
              type="button"
              class="fold"
              aria-expanded={!collapsed}
              onclick={() => studioLayout.toggleCollapsed(p.id)}
            >
              <ChevronDown size={14} aria-hidden="true" />{p.title()}
            </button>
          </h3>
          <PanelStatusBadge id={p.id} />
          {@render actions(p, i)}
        </header>
        {#if !collapsed}<div class="body"><PanelHost panel={p} {studio} /></div>{/if}
      </section>
    {/each}
  </svelte:element>
{/if}

<style>
  .side {
    position: relative;
    overflow-y: auto;
    padding: var(--space-3);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--space-3);
  }
  .side > section {
    min-width: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .side[hidden],
  .tabs[hidden],
  .chart[hidden] {
    display: none;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
  }
  section:not(.folded) > header {
    border-bottom: 1px solid var(--border);
  }
  .body {
    min-width: 0;
    padding: var(--space-2);
  }
  header h3 {
    flex: 1;
    min-width: 0;
    margin: 0;
  }
  .fold {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    width: 100%;
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }
  .fold :global(svg) {
    flex: none;
    rotate: 0deg;
  }
  .fold[aria-expanded='false'] :global(svg) {
    rotate: -90deg;
  }
  @media (prefers-reduced-motion: no-preference) {
    .fold :global(svg) {
      transition: rotate 0.15s;
    }
  }
  /* Only the grip starts a drag, so text stays selectable and touch scrolling still works elsewhere. */
  .grip,
  .tab [role='tab'] {
    cursor: grab;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }
  .grip {
    display: flex;
    padding: var(--space-1);
    color: var(--muted);
  }
  .grip:hover {
    color: var(--text);
  }
  /* Chrome is quiet until the panel is used. Touch has no hover, so it stays visible there. */
  .grip,
  header :global(.trigger),
  .tab :global(.trigger) {
    color: var(--muted);
    opacity: 0.6;
  }
  section:is(:hover, :focus-within) :is(.grip, header :global(.trigger)),
  .tab:is(:hover, :focus-within) :global(.trigger) {
    opacity: 1;
  }
  @media (hover: none) {
    .grip,
    header :global(.trigger),
    .tab :global(.trigger) {
      opacity: 1;
    }
  }
  /* The 28px control height only pays off for touch, on desktop it pushes the title row down. */
  @media (pointer: fine) {
    .grip,
    .fold {
      min-height: 0;
    }
  }
  :global(html.panel-dragging),
  :global(html.panel-dragging *) {
    cursor: grabbing !important;
  }
  /* The lifted real item follows the pointer, leaves its slot and ignores the pointer so hit tests see the docks. */
  [data-lifted] {
    position: fixed;
    z-index: 30;
    scale: 1.02;
    pointer-events: none;
    background: var(--surface);
    border-radius: var(--radius-lg);
    padding: var(--space-2);
    outline: 1px solid var(--primary);
    opacity: var(--drop-lift-opacity, 0.95);
    overflow: hidden;
  }
  .slot {
    flex: none;
    box-sizing: border-box;
    border: 1px dashed var(--drop-slot-border, var(--border));
    border-radius: var(--radius-lg);
  }
  .tab[data-lifted] {
    background: var(--bg);
  }
  /* Drop marker: a ring and a line in the gap, fixed so nothing shifts while dragging. */
  [data-drop]::before,
  [data-drop]::after {
    content: '';
    position: fixed;
    left: var(--drop-x);
    top: var(--drop-y);
    z-index: 40;
    pointer-events: none;
    background: var(--drop-marker-color, var(--primary));
  }
  [data-drop]::after {
    width: var(--drop-w);
    height: var(--drop-line, 3px);
    border-radius: 2px;
    translate: 0 -50%;
  }
  [data-drop]::before {
    width: var(--drop-ring, 10px);
    height: var(--drop-ring, 10px);
    border-radius: 50%;
    translate: -50% -50%;
  }
  [data-drop][data-dock='bottom']::after {
    width: var(--drop-line, 3px);
    height: var(--drop-w);
    translate: -50% 0;
  }
  [data-drop][data-dock='bottom']::before {
    translate: -50% 0;
  }
  @media (forced-colors: active) {
    [data-drop]::before,
    [data-drop]::after {
      background: Highlight;
    }
    [data-lifted] {
      border: 1px solid CanvasText;
    }
  }
  .transport {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding-right: var(--space-3);
  }
  .transport > :global(:first-child) {
    flex: 1;
    min-width: 0;
  }
  .chart {
    height: var(--chart);
    padding: var(--space-2) var(--space-2);
    border-top: 1px solid var(--border);
  }
  .tabs {
    position: relative;
    display: flex;
    padding: var(--space-half);
  }
  .tab {
    display: flex;
    align-items: center;
  }
  .tab [role='tab'] {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-2);
    font-size: var(--text-sm);
    font-weight: 500;
  }

  @media (max-width: 800px) {
    /* Stacked phone layout: docks flow and never collapse. */
    .side[hidden] {
      display: grid;
    }
    .chart[hidden] {
      display: block;
    }
    .tabs[hidden] {
      display: flex;
    }
    .chart {
      height: 150px;
    }
  }
</style>
