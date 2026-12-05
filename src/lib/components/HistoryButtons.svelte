<script lang="ts">
  import Redo2 from '@lucide/svelte/icons/redo-2';
  import Undo2 from '@lucide/svelte/icons/undo-2';

  import { m } from '#lib/paraglide/messages';
  import { type HistoryControls, historyShortcut } from '#lib/state/history.svelte';

  let { history }: { history: HistoryControls } = $props();

  const undoLabel = $derived(m.history_undo({ shortcut: historyShortcut(false) }));
  const redoLabel = $derived(m.history_redo({ shortcut: historyShortcut(true) }));
</script>

<button
  onclick={() => history.undo()}
  disabled={!history.canUndo}
  aria-label={undoLabel}
  title={undoLabel}
  aria-keyshortcuts="Control+Z Meta+Z"
>
  <Undo2 size={16} aria-hidden="true" />
</button>
<button
  onclick={() => history.redo()}
  disabled={!history.canRedo}
  aria-label={redoLabel}
  title={redoLabel}
  aria-keyshortcuts="Control+Shift+Z Control+Y Meta+Shift+Z"
>
  <Redo2 size={16} aria-hidden="true" />
</button>
