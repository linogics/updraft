<script lang="ts">
  import Ruler from '@lucide/svelte/icons/ruler';

  import { m } from '#lib/paraglide/messages';
  import { measure } from '#lib/state/measure.svelte';
</script>

<button
  type="button"
  aria-pressed={measure.active}
  aria-keyshortcuts="M"
  title={m.measure_title()}
  onclick={() => measure.toggle()}
>
  <Ruler size={14} aria-hidden="true" />
  {m.measure_tool()}
</button>
