<script lang="ts">
  let { message }: { message: string } = $props();
</script>

<p class="error" role="alert">{message}</p>

<style>
  .error {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--danger);
    border-radius: var(--radius);
    color: var(--danger);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
</style>
