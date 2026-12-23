<script lang="ts">
  import { tick } from 'svelte';

  import { type RouteData, routeData, routeName } from '#lib/club/routes';
  import { createError, daysProblem, taskCreator, weekFrom } from '#lib/club/tasks';
  import { m } from '#lib/paraglide/messages';
  import { syncClient } from '#lib/sync/client.svelte';

  /** "Use as task" of a shared route, for admins. */
  let { clubId, name, route }: { clubId: string; name: string; route: RouteData } = $props();

  const create = taskCreator(() => syncClient.clubsApi());
  const id = $props.id();

  let open = $state(false);
  let first = $state('');
  let last = $state('');
  let busy = $state(false);
  let invalid = $state(false);
  let error = $state('');
  let done = $state('');

  let toggle: HTMLButtonElement;
  let firstInput = $state<HTMLInputElement>();
  let lastInput = $state<HTMLInputElement>();

  async function show() {
    open = !open;
    error = '';
    done = '';
    invalid = false;
    if (!open) return;

    ({ first, last } = weekFrom(new Date().toLocaleDateString('sv')));
    await tick();
    firstInput?.focus();
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;

    const problem = daysProblem(first, last);
    invalid = !!problem;
    error = problem ?? '';
    if (problem) {
      lastInput?.focus();
      return;
    }

    busy = true;
    try {
      await create(clubId, routeName(name), routeData(route), first, last);
      open = false;
      done = m.club_task_created();
      await tick();
      toggle.focus();
    } catch (err) {
      error = createError(err);
    } finally {
      busy = false;
    }
  }
</script>

<button
  bind:this={toggle}
  aria-expanded={open}
  aria-label={m.club_task_use_aria({ name })}
  disabled={syncClient.readOnly}
  title={syncClient.readOnly ? m.sync_read_only_hint() : undefined}
  onclick={show}
>
  {m.club_task_use()}
</button>
<span role="status">{done}</span>
{#if open}
  <form novalidate onsubmit={submit}>
    <label>
      {m.club_task_first_day()}
      <input type="date" required bind:this={firstInput} bind:value={first} oninput={() => (invalid = false)} />
    </label>
    <label>
      {m.club_task_last_day()}
      <input
        type="date"
        required
        bind:this={lastInput}
        bind:value={last}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        oninput={() => (invalid = false)}
      />
    </label>
    <button type="submit" disabled={busy}>{m.club_task_create()}</button>
    <p id="{id}-error" role="alert">{error}</p>
  </form>
{/if}

<style>
  form {
    display: flex;
    flex-basis: 100%;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-3);
  }
  label {
    display: grid;
    gap: var(--space-1);
  }
  input[aria-invalid='true'] {
    border-color: var(--danger);
  }
  [role='alert'] {
    flex-basis: 100%;
    margin: 0;
    color: var(--danger);
  }
  [role='alert']:empty,
  [role='status']:empty {
    display: none;
  }
</style>
