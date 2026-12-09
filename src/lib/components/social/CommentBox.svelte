<script lang="ts">
  import { untrack } from 'svelte';

  import {
    applyMention,
    canSendComment,
    commentLength,
    MAX_COMMENT,
    type Mention,
    mentionIdsFor,
    mentionQuery
  } from '#lib/club/social';
  import { m } from '#lib/paraglide/messages';

  /** `onsubmit` gets the trimmed text and the ids of the members still named in it. It throws to keep the text. */
  let {
    members,
    initial = '',
    initialMentionIds = [],
    label,
    sendLabel,
    onsubmit,
    oncancel
  }: {
    members: Mention[];
    initial?: string;
    initialMentionIds?: string[];
    label: string;
    sendLabel: string;
    onsubmit: (text: string, mentionIds: string[]) => Promise<void>;
    oncancel?: () => void;
  } = $props();

  let text = $state(untrack(() => initial));
  const seeded = untrack(() => initialMentionIds);
  let picked = $state.raw<Mention[]>([]);
  let caret = $state(0);
  let active = $state(0);
  let busy = $state(false);
  let closed = $state(false);
  let area: HTMLTextAreaElement;
  const id = $props.id();

  const at = $derived(mentionQuery(text, caret));
  const options = $derived(
    at ? members.filter((x) => x.name.toLowerCase().startsWith(at.query.toLowerCase())).slice(0, 6) : []
  );
  const open = $derived(options.length > 0 && !closed);
  const length = $derived(commentLength(text));

  // A shorter list must not leave the highlight past its end.
  $effect(() => {
    if (active >= options.length) active = 0;
  });

  function pick(x: Mention | undefined) {
    if (!at || !x) return;

    const next = applyMention(text, at, x.name);
    text = next.text;
    picked = [...picked, x];
    active = 0;
    queueMicrotask(() => {
      area.focus();
      area.setSelectionRange(next.caret, next.caret);
      caret = next.caret;
    });
  }

  function keydown(e: KeyboardEvent) {
    if (!open) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length;
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closed = true;
    }
  }

  async function send(e: SubmitEvent) {
    e.preventDefault();
    if (!canSendComment(text) || busy) return;

    busy = true;
    try {
      await onsubmit(text.trim(), mentionIdsFor(text, picked, seeded, members));
      text = '';
      picked = [];
    } catch {
      // The caller shows the error and the text stays for another try.
    } finally {
      busy = false;
    }
  }
</script>

<form onsubmit={send}>
  <label for="{id}-text">{label}</label>
  <textarea
    id="{id}-text"
    bind:this={area}
    bind:value={text}
    rows="3"
    role="combobox"
    aria-expanded={open}
    aria-controls="{id}-list"
    aria-autocomplete="list"
    aria-activedescendant={open ? `${id}-opt-${active}` : undefined}
    aria-describedby="{id}-hint"
    onkeydown={keydown}
    oninput={(e) => ((caret = e.currentTarget.selectionStart), (closed = false))}
    onclick={(e) => (caret = e.currentTarget.selectionStart)}
    onkeyup={(e) => !open && (caret = e.currentTarget.selectionStart)}></textarea>
  {#if open}
    <ul id="{id}-list" role="listbox" aria-label={m.social_mention_list()}>
      {#each options as x, i (x.id)}
        <li id="{id}-opt-{i}" role="option" aria-selected={i === active}>
          <button type="button" tabindex="-1" onmousedown={(e) => (e.preventDefault(), pick(x))}>{x.name}</button>
        </li>
      {/each}
    </ul>
  {/if}
  <p id="{id}-hint" class="muted">
    {m.social_comment_hint()}
    <span class:over={length > MAX_COMMENT}>{m.social_comment_count({ count: length, max: MAX_COMMENT })}</span>
  </p>
  <div class="row">
    <button type="submit" disabled={!canSendComment(text) || busy}>{sendLabel}</button>
    {#if oncancel}<button type="button" onclick={oncancel}>{m.social_cancel()}</button>{/if}
  </div>
</form>

<style>
  form {
    display: grid;
    gap: var(--space-2);
    position: relative;
  }
  textarea {
    width: 100%;
    resize: vertical;
  }
  .row {
    display: flex;
    gap: var(--space-2);
  }
  .muted {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .over {
    color: var(--danger);
  }
  ul {
    position: absolute;
    top: 100%;
    z-index: 5;
    margin: 0;
    padding: var(--space-1);
    list-style: none;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  li {
    padding: 0;
  }
  li[aria-selected='true'] button {
    background: var(--border);
  }
  li button {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
  }
</style>
