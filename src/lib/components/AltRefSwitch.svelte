<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { altRefPrefs } from '#lib/state/altRefPrefs.svelte';
</script>

<span class="group" role="group" aria-label={m.altref_label()}>
  <button aria-pressed={altRefPrefs.ref === 'msl'} onclick={() => altRefPrefs.set('msl')}>MSL</button>
  <button aria-pressed={altRefPrefs.ref === 'agl'} onclick={() => altRefPrefs.set('agl')}>AGL</button>
</span>

<style>
  /* Named group, not switch: app.css gives .switch a flex gap and margin. */
  .group {
    display: flex;
    margin-bottom: var(--space-2);
  }
  button {
    border-radius: 0;
    padding: 0 var(--space-2);
    font-size: var(--text-xs);
  }
  button:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  button:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
  }
</style>
