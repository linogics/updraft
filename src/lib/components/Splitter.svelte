<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';

  /**
   * Window splitter (WAI-ARIA pattern). Drag or arrow keys resize, Enter collapses,
   * double-click resets. With `ontoggle`, dragging below half of `min` collapses the panel and
   * dragging back reopens it, a click on the collapsed strip reopens it. `sign` is -1 when moving
   * left/up makes the controlled panel bigger, `scale` converts pixels to the unit of `value`.
   */
  let {
    label,
    axis,
    value,
    min,
    max,
    sign = 1,
    scale = 1,
    open = true,
    onchange,
    onreset,
    ontoggle
  }: {
    label: string;
    axis: 'x' | 'y';
    value: number;
    min: number;
    max: number;
    sign?: 1 | -1;
    scale?: number;
    open?: boolean;
    onchange: (v: number) => void;
    onreset: () => void;
    ontoggle?: () => void;
  } = $props();

  const KEY_STEP_PX = 16;
  const CLICK_SLOP_PX = 3;
  let start: { pos: number; value: number; wasOpen: boolean; moved: boolean } | null = $state(null);

  const pos = (e: PointerEvent) => (axis === 'x' ? e.clientX : e.clientY);

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // A collapsed panel drags out from zero.
    start = { pos: pos(e), value: open ? value : 0, wasOpen: open, moved: false };
  }

  function move(e: PointerEvent) {
    if (!start) return;
    const delta = pos(e) - start.pos;
    if (Math.abs(delta) >= CLICK_SLOP_PX) start.moved = true;
    const raw = start.value + sign * delta * scale;
    if (!ontoggle) {
      if (open) onchange(raw);
    } else if (raw < min / 2) {
      if (open) ontoggle();
    } else {
      if (!open) ontoggle();
      onchange(open ? raw : Math.max(raw, min));
    }
  }

  function up() {
    // A plain click on the collapsed strip reopens at the stored size.
    if (start && !start.wasOpen && !start.moved && !open) ontoggle?.();
    start = null;
  }

  function key(e: KeyboardEvent) {
    const back = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
    const fwd = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
    if (e.key === 'Enter' && ontoggle) ontoggle();
    else if (!open) return;
    else if (e.key === back || e.key === fwd) onchange(value + sign * (e.key === fwd ? 1 : -1) * KEY_STEP_PX * scale);
    else if (e.key === 'Home') onchange(min);
    else if (e.key === 'End') onchange(max);
    else return;
    e.preventDefault();
  }
</script>

<div class="splitter {axis}">
  <!-- A focusable separator is an interactive widget in ARIA, Svelte does not know that. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="bar"
    class:dragging={!!start}
    role="separator"
    tabindex="0"
    aria-label={label}
    aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-valuenow={open ? Math.round(value * 100) / 100 : min}
    aria-valuemin={min}
    aria-valuemax={max}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={() => (start = null)}
    ondblclick={() => open && onreset()}
    onkeydown={key}
  >
    {#if axis === 'x'}
      <EllipsisVertical class="grip" size={14} aria-hidden="true" />
    {:else}
      <Ellipsis class="grip" size={14} aria-hidden="true" />
    {/if}
  </div>
</div>

<style>
  .splitter {
    position: relative;
    z-index: 3;
  }
  .bar {
    position: absolute;
    inset: 0;
    touch-action: none;
  }
  /* The gutter between panels is the handle. A thin line shows on hover, drag and focus. */
  .x .bar {
    inset: 0 1px;
    cursor: col-resize;
  }
  .y .bar {
    inset: 1px 0;
    cursor: row-resize;
  }
  .splitter.x {
    width: 6px;
  }
  .splitter.y {
    height: 6px;
  }
  /* Wider invisible hit area around the 1px line. */
  .bar::before {
    content: '';
    position: absolute;
  }
  .x .bar::before {
    inset: 0 -4px;
  }
  .y .bar::before {
    inset: -4px 0;
  }
  .splitter:hover .bar,
  .bar.dragging,
  .bar:focus-visible {
    background: var(--primary-hi);
    outline: none;
  }
  .bar :global(.grip) {
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    color: var(--muted);
    opacity: 0.5;
    pointer-events: none;
  }
  .splitter:hover .bar :global(.grip),
  .bar.dragging :global(.grip),
  .bar:focus-visible :global(.grip) {
    color: var(--text);
    opacity: 1;
  }
</style>
