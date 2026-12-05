<script lang="ts">
  import { cleanTags } from '#lib/domain/logbook';
  import { m } from '#lib/paraglide/messages';
  import { tagColor } from '#lib/ui/tagColor';

  let { tags = $bindable([]), suggestions = [] }: { tags: string[]; suggestions?: string[] } = $props();

  let value = $state('');
  const listId = `tag-suggestions-${crypto.randomUUID()}`;
  const options = $derived(suggestions.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase())));

  function commit() {
    if (value.trim()) tags = cleanTags([...tags, value]);
    value = '';
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Backspace' && !value) tags = tags.slice(0, -1);
  }
</script>

<span class="tags">
  {#each tags as t (t)}
    <span class="tag" style:--tag={tagColor(t)}>
      {t}
      <button
        type="button"
        aria-label={m.logbook_tag_remove({ tag: t })}
        onclick={() => (tags = tags.filter((x) => x !== t))}
      >
        ✕
      </button>
    </span>
  {/each}
  <input
    list={listId}
    bind:value
    {onkeydown}
    onblur={commit}
    maxlength="32"
    autocomplete="off"
    placeholder={m.logbook_tag_add_hint()}
    aria-label={m.logbook_tags()}
  />
  <datalist id={listId}>
    {#each options as s (s)}<option value={s}></option>{/each}
  </datalist>
</span>

<style>
  .tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }
  .tag {
    display: inline-flex;
    align-items: center;
    gap: var(--space-half);
    padding-left: var(--space-2);
    border: 1px solid var(--tag);
    background: color-mix(in srgb, var(--tag) 18%, transparent);
    border-radius: 999px;
    font-size: var(--text-sm);
  }
  .tag button {
    border: 0;
    background: none;
    border-radius: 999px;
    padding: 0 var(--space-2);
  }
  input {
    flex: 1 1 10em;
  }
</style>
