<script lang="ts">
  import { m } from '#lib/paraglide/messages';

  let {
    onurl,
    busy = false,
    disabled = false
  }: {
    onurl: (url: string) => void;
    busy?: boolean;
    disabled?: boolean;
  } = $props();

  let url = $state('');
</script>

<form
  onsubmit={(e) => {
    e.preventDefault();
    onurl(url.trim());
  }}
>
  <label for="track-url">{m.track_url_label()}</label>
  <div>
    <input
      id="track-url"
      type="url"
      name="url"
      required
      autocomplete="off"
      spellcheck="false"
      placeholder="https://"
      bind:value={url}
    />
    <button disabled={busy || disabled}>{busy ? m.drop_processing() : m.track_url_open()}</button>
  </div>
</form>

<style>
  form {
    display: grid;
    gap: var(--space-1);
  }
  label {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  div {
    display: flex;
    gap: var(--space-2);
  }
  input {
    flex: 1;
    min-width: 0;
  }
</style>
