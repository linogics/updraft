<script lang="ts">
  import { buildWingMesh, type WingColors, type WingKind } from '@linogics/updraft-glider/wingModel';

  import type { GliderPattern } from '#lib/gliders/glider';
  import { m } from '#lib/paraglide/messages';

  let { kind, colors, pattern }: { kind: WingKind; colors: WingColors; pattern: GliderPattern } = $props();

  const SIZE = 200;
  let yaw = $state(150);
  let pitch = $state(25);
  let zoom = $state(1);
  let drag: { x: number; y: number } | null = null;

  const mesh = $derived(buildWingMesh(kind, colors, pattern));

  /** Orthographic projection of every triangle, far ones first so near ones paint over them. */
  const triangles = $derived.by(() => {
    const { positions: p, colors: c } = mesh;
    const [sy, cy, sp, cp] = [yaw, pitch].flatMap((a) => [
      Math.sin((a * Math.PI) / 180),
      Math.cos((a * Math.PI) / 180)
    ]);
    // Centre on the middle of the bounding box so the wing stays put while it turns.
    const mid = [0, 1, 2].map((k) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = k; i < p.length; i += 3) [lo, hi] = [Math.min(lo, p[i]), Math.max(hi, p[i])];
      return (lo + hi) / 2;
    });
    const scale = (SIZE / 2 / 9) * zoom;
    const out: { points: string; depth: number; fill: string }[] = [];
    for (let t = 0; t < p.length / 9; t++) {
      let depth = 0;
      const pts: string[] = [];
      for (let k = 0; k < 3; k++) {
        const i = (t * 3 + k) * 3;
        const [x, y, z] = [p[i] - mid[0], p[i + 1] - mid[1], p[i + 2] - mid[2]];
        const [x1, z1] = [x * cy + z * sy, -x * sy + z * cy];
        const [y2, z2] = [y * cp - z1 * sp, y * sp + z1 * cp];
        pts.push(`${(SIZE / 2 - x1 * scale).toFixed(1)},${(SIZE / 2 - y2 * scale).toFixed(1)}`);
        depth += z2;
      }

      const i = t * 9;
      out.push({ points: pts.join(' '), depth, fill: `rgb(${c[i]},${c[i + 1]},${c[i + 2]})` });
    }

    return out.sort((a, b) => b.depth - a.depth);
  });

  function move(e: PointerEvent) {
    if (!drag) return;
    yaw += (e.clientX - drag.x) * 0.6;
    pitch = Math.max(-90, Math.min(90, pitch + (e.clientY - drag.y) * 0.6));
    drag = { x: e.clientX, y: e.clientY };
  }
</script>

<div class="preview">
  <svg
    viewBox="0 0 {SIZE} {SIZE}"
    role="img"
    aria-label={m.gliders_wing_preview()}
    onpointerdown={(e) => {
      drag = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onpointermove={move}
    onpointerup={() => (drag = null)}
    onpointercancel={() => (drag = null)}
    onwheel={(e) => {
      e.preventDefault();
      zoom = Math.max(0.5, Math.min(3, zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    }}
  >
    {#each triangles as tri, i (i)}
      <polygon points={tri.points} fill={tri.fill} stroke={tri.fill} stroke-width="0.4" />
    {/each}
  </svg>
  <label>
    {m.gliders_wing_zoom()}
    <input type="range" min="0.5" max="3" step="0.1" bind:value={zoom} />
  </label>
</div>

<style>
  .preview {
    display: grid;
    gap: var(--space-1);
    justify-items: center;
  }
  svg {
    width: 100%;
    max-width: 240px;
    background: var(--surface-2, rgba(128, 128, 128, 0.15));
    border-radius: var(--radius-sm);
    cursor: grab;
    touch-action: none;
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
</style>
