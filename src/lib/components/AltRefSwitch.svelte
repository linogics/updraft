<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { altRefPrefs } from '#lib/state/altRefPrefs.svelte';
</script>

<span class="switch" role="group" aria-label={m.altref_label()}>
  <button aria-pressed={altRefPrefs.ref === 'msl'} onclick={() => altRefPrefs.set('msl')}>MSL</button>
  <button aria-pressed={altRefPrefs.ref === 'agl'} onclick={() => altRefPrefs.set('agl')}>AGL</button>
</span>

<style>
  .switch {
    display: inline-flex;
    margin-left: 6px;
    font-weight: 400;
  }
  button {
    padding: 0 6px;
    font-size: var(--text-xs);
  }
  button:first-child {
    border-radius: var(--radius-sm) 0 0 var(--radius-sm);
  }
  button:last-child {
    border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
    margin-left: -1px;
  }
</style>
