<script lang="ts">
  import { CAMERA_MODES, LAYOUTS } from '#lib/domain/scene';
  import { m } from '#lib/paraglide/messages';
  import type { HistoryControls } from '#lib/state/history.svelte';
  import type { StudioState } from '#lib/state/studio.svelte';

  import HistoryButtons from './HistoryButtons.svelte';
  import MeasureButton from './measure/MeasureButton.svelte';
  import PanelsMenu from './studio/PanelsMenu.svelte';
  import TopBar from './TopBar.svelte';

  let { studio, history }: { studio: StudioState; history: HistoryControls } = $props();

  const LAYOUT_LABELS = { '3d': () => '3D', '2d': () => '2D', split: () => m.layout_split() } as const;
  const CAMERA_LABELS = {
    follow: () => m.camera_follow(),
    cockpit: () => m.camera_cockpit(),
    orbit: () => m.camera_orbit(),
    free: () => m.camera_free(),
    keys: () => m.camera_keys()
  } as const;
</script>

<TopBar title={m.home_studio_title()} compact>
  {#snippet center()}
    <div class="group" role="group" aria-label={m.toolbar_layout()}>
      {#each LAYOUTS as l (l)}
        <button aria-pressed={studio.layout === l} onclick={() => (studio.layout = l)}>{LAYOUT_LABELS[l]()}</button>
      {/each}
    </div>

    <div class="group wide" role="group" aria-label={m.toolbar_camera()}>
      {#each CAMERA_MODES as c (c)}
        <button aria-pressed={studio.camera === c} onclick={() => (studio.camera = c)}>{CAMERA_LABELS[c]()}</button>
      {/each}
    </div>
    <!-- The segmented control is too wide for a phone, so a select takes its place there. -->
    <select class="narrow" aria-label={m.toolbar_camera()} bind:value={studio.camera}>
      {#each CAMERA_MODES as c (c)}<option value={c}>{CAMERA_LABELS[c]()}</option>{/each}
    </select>
  {/snippet}
  {#snippet actions()}
    <MeasureButton />
    <HistoryButtons {history} />
    <PanelsMenu />
  {/snippet}
</TopBar>

<style>
  .group {
    display: flex;
  }
  .narrow {
    display: none;
    text-transform: capitalize;
  }
  @media (max-width: 800px) {
    .wide {
      display: none;
    }
    .narrow {
      display: block;
    }
  }
  .group button {
    border-radius: 0;
    text-transform: capitalize;
  }
  .group button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .group button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
</style>
