<script lang="ts">
  import { m } from '#lib/paraglide/messages';
  import { trackAccept, trackFiles } from '#lib/ui/trackFiles';

  let {
    onfiles,
    busy = false,
    compact = false,
    hint = m.drop_hint(),
    disabled = false
  }: {
    onfiles: (files: File[]) => void;
    busy?: boolean;
    compact?: boolean;
    hint?: string;
    disabled?: boolean;
  } = $props();

  let over = $state(false);

  function accept(list: FileList | null | undefined) {
    const files = trackFiles(list);
    if (files.length && !disabled) onfiles(files);
  }
</script>

<label
  class="drop"
  class:over
  class:compact
  class:disabled
  title={disabled ? m.sync_read_only_hint() : undefined}
  ondragover={(e) => {
    e.preventDefault();
    over = true;
  }}
  ondragleave={() => (over = false)}
  ondrop={(e) => {
    e.preventDefault();
    over = false;
    accept(e.dataTransfer?.files);
  }}
>
  <input
    type="file"
    accept={trackAccept()}
    multiple
    disabled={busy || disabled}
    onchange={(e) => accept(e.currentTarget.files)}
  />
  <strong>{busy ? m.drop_processing() : m.drop_here()}</strong>
  <span>{hint}</span>
  <small>{m.drop_privacy()}</small>
</label>

<style>
  .drop {
    display: grid;
    place-items: center;
    gap: 6px;
    padding: 40px 20px;
    border: 2px dashed var(--border-hi);
    border-radius: var(--radius-lg);
    text-align: center;
    cursor: pointer;
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  .drop.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .drop:not(.disabled).over,
  .drop:not(.disabled):hover {
    border-color: var(--primary-hi);
    background: var(--primary-dim);
  }
  .drop.compact {
    padding: 18px 16px;
    border-width: 1px;
  }
  .compact strong {
    font-size: 15px;
  }
  input {
    display: none;
  }
  strong {
    font-size: 18px;
  }
  span {
    color: var(--muted);
    font-size: var(--text-md);
  }
  small {
    color: var(--muted);
    font-size: var(--text-sm);
  }
</style>
